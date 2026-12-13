import path from 'node:path';
import {
  Node,
  Edge,
  Diagnostic,
  compareCodepoints,
  createServiceNodeId,
  createImageNodeId,
  createCertNodeId,
  createKeyNodeId,
  createModuleNodeId,
  createEnvNodeId,
} from '@rehan-shashi/timebomb-schema';
import { matchesGitignore } from '@rehan-shashi/timebomb-core';
import { splitLines, safeParseYamlDocuments } from '@rehan-shashi/timebomb-parsers';
import { isMap, isSeq, isScalar, isNode, type LineCounter } from 'yaml';
import { Extractor, ExtractorContext, ExtractionResult } from './types.js';

function getYamlLine(node: unknown, lc: LineCounter, fallback: number): number {
  if (isNode(node) && node.range) {
    return lc.linePos(node.range[0]).line;
  }
  return fallback;
}

function getNodeString(node: unknown): string {
  if (!node) return '';
  if (isScalar(node)) return String(node.value ?? '');
  if (
    typeof node === 'object' &&
    node !== null &&
    'toJSON' in node &&
    typeof (node as { toJSON: () => unknown }).toJSON === 'function'
  ) {
    const val = (node as { toJSON: () => unknown }).toJSON();
    return typeof val === 'string' || typeof val === 'number' ? String(val) : '';
  }
  return '';
}

function isComposeFile(filePath: string): boolean {
  const base = filePath.split('/').pop()?.toLowerCase() ?? '';
  return (
    /^docker-compose(?:\.[a-z0-9_-]+)?\.ya?ml$/.test(base) ||
    /^compose(?:\.[a-z0-9_-]+)?\.ya?ml$/.test(base)
  );
}

export class ComposeExtractor implements Extractor {
  public readonly name = 'compose';

  public extract(context: ExtractorContext): ExtractionResult {
    const nodes: Node[] = [];
    const edges: Edge[] = [];
    const diagnostics: Diagnostic[] = [];

    // Sort compose files so base files (docker-compose.yml) come before override files (docker-compose.override.yml)
    const composeFiles = context.files
      .filter((f) => isComposeFile(f.path))
      .sort((a, b) => {
        const aOv = a.path.includes('.override.') ? 1 : 0;
        const bOv = b.path.includes('.override.') ? 1 : 0;
        if (aOv !== bOv) return aOv - bOv;
        return compareCodepoints(a.path, b.path);
      });

    // Shared service ID map per directory so docker-compose.override.yml merges into base service nodes
    const dirServiceIds = new Map<string, Map<string, string>>();

    for (const file of composeFiles) {
      const composeDir = path.posix.dirname(file.path);
      let dirMap = dirServiceIds.get(composeDir);
      if (!dirMap) {
        dirMap = new Map();
        dirServiceIds.set(composeDir, dirMap);
      }

      const {
        docs,
        lineCounter: lc,
        diagnostics: yamlDiags,
      } = safeParseYamlDocuments(file.content);
      for (const yd of yamlDiags) {
        diagnostics.push({
          code: /duplicate/i.test(yd.message) ? 'YAML_DUPLICATE_KEY' : 'YAML_PARSE_ERROR',
          message: yd.message,
          file: file.path,
          line: yd.line ?? 1,
          severity: yd.severity === 'error' ? 'warning' : yd.severity,
        });
      }

      const doc = docs[0];
      if (!doc?.contents || !isMap(doc.contents)) continue;

      const secretFileMap = new Map<string, string>();
      const secretsItem = doc.contents.items.find(
        (item) => item.key && isScalar(item.key) && item.key.value === 'secrets',
      );
      if (secretsItem && isMap(secretsItem.value)) {
        for (const secPair of secretsItem.value.items) {
          const secName = getNodeString(secPair.key);
          if (isMap(secPair.value)) {
            const fileField = secPair.value.get('file');
            if (fileField) {
              secretFileMap.set(secName, String(fileField));
            }
          }
        }
      }

      const servicesItem = doc.contents.items.find(
        (item) => item.key && isScalar(item.key) && item.key.value === 'services',
      );
      if (!servicesItem || !isMap(servicesItem.value)) continue;

      for (const svcPair of servicesItem.value.items) {
        if (!svcPair.key) continue;
        const svcName = getNodeString(svcPair.key);
        if (!svcName) continue;

        const svcLine = getYamlLine(svcPair.key, lc, 1);
        // Reuse service node ID from base compose file if this is an override in same directory
        const svcNodeId = dirMap.get(svcName) ?? createServiceNodeId(file.path, svcName);
        if (!dirMap.has(svcName)) {
          dirMap.set(svcName, svcNodeId);
          nodes.push({
            id: svcNodeId,
            type: 'service',
            label: svcName,
            location: { file: file.path, startLine: svcLine, endLine: svcLine },
            env: 'prod',
            meta: { serviceName: svcName },
          });
        }

        if (!isMap(svcPair.value)) continue;

        for (const prop of svcPair.value.items) {
          if (!prop.key) continue;
          const propName = getNodeString(prop.key);
          const propLine = getYamlLine(prop.key, lc, svcLine);

          // image: <ref> (tag interpolated ${VAR} as static-heuristic)
          if (propName === 'image' && prop.value) {
            const imageRef = getNodeString(prop.value);
            if (imageRef) {
              const hasInterp = imageRef.includes('${');
              const imgNodeId = createImageNodeId(imageRef, file.path);
              nodes.push({
                id: imgNodeId,
                type: 'image',
                label: imageRef,
                location: { file: file.path, startLine: propLine, endLine: propLine },
                env: 'prod',
              });
              edges.push({
                from: svcNodeId,
                to: imgNodeId,
                kind: 'requires',
                confidence: hasInterp ? 'static-heuristic' : 'static-exact',
                evidence: {
                  file: file.path,
                  line: propLine,
                  snippetRef: `image: ${imageRef}`,
                  description: hasInterp
                    ? `Compose service ${svcName} uses interpolated image ${imageRef}`
                    : `Compose service ${svcName} runs image ${imageRef}`,
                },
                fallback: 'none',
              });
            }
          }

          // network_mode: service:<target>
          if (propName === 'network_mode' && prop.value) {
            const nm = getNodeString(prop.value);
            if (nm.startsWith('service:')) {
              const targetSvc = nm.slice('service:'.length).trim();
              const targetId = dirMap.get(targetSvc) ?? createServiceNodeId(file.path, targetSvc);
              edges.push({
                from: svcNodeId,
                to: targetId,
                kind: 'requires',
                confidence: 'static-exact',
                evidence: {
                  file: file.path,
                  line: propLine,
                  snippetRef: `network_mode: ${nm}`,
                  description: `Compose service ${svcName} shares network_mode with service ${targetSvc}`,
                },
                fallback: 'none',
              });
            }
          }

          // env_file: .env or [...]
          if (propName === 'env_file' && prop.value) {
            const envFiles: Array<{ ref: string; line: number }> = [];
            if (isSeq(prop.value)) {
              for (const item of prop.value.items) {
                envFiles.push({
                  ref: getNodeString(item),
                  line: getYamlLine(item, lc, propLine),
                });
              }
            } else {
              envFiles.push({ ref: getNodeString(prop.value), line: propLine });
            }
            for (const ef of envFiles) {
              if (!ef.ref) continue;
              const resolvedEf = path.posix.normalize(
                composeDir === '.' ? ef.ref : path.posix.join(composeDir, ef.ref),
              );
              const envNodeId = createEnvNodeId(`env_file:${resolvedEf}`, file.path);
              nodes.push({
                id: envNodeId,
                type: 'env',
                label: resolvedEf,
                location: { file: file.path, startLine: ef.line, endLine: ef.line },
                env: 'prod',
              });
              edges.push({
                from: svcNodeId,
                to: envNodeId,
                kind: 'requires',
                confidence: 'static-exact',
                evidence: {
                  file: file.path,
                  line: ef.line,
                  snippetRef: `env_file: ${ef.ref}`,
                  description: `Compose service ${svcName} loads env_file ${resolvedEf}`,
                },
                fallback: 'none',
              });
            }
          }

          // build: <context> or { context, dockerfile }
          if (propName === 'build' && prop.value) {
            let buildContext = '.';
            let dockerfileName = 'Dockerfile';

            if (isMap(prop.value)) {
              buildContext = String(prop.value.get('context') ?? '.');
              dockerfileName = String(prop.value.get('dockerfile') ?? 'Dockerfile');
            } else {
              buildContext = getNodeString(prop.value) || '.';
            }

            const contextDir = path.posix.normalize(
              composeDir === '.' ? buildContext : path.posix.join(composeDir, buildContext),
            );

            if (contextDir.startsWith('..') || path.posix.isAbsolute(buildContext)) {
              diagnostics.push({
                code: 'COMPOSE_CONTEXT_OUTSIDE_REPO',
                message: `Compose service "${svcName}" build context "${buildContext}" escapes repository root`,
                file: file.path,
                line: propLine,
                severity: 'warning',
              });
              continue;
            }

            const dockerfilePath = path.posix.normalize(
              contextDir === '.' ? dockerfileName : path.posix.join(contextDir, dockerfileName),
            );

            const matchedDockerfile = context.files.find(
              (f) => f.path === dockerfilePath || (contextDir === '.' && f.path === dockerfileName),
            );

            if (matchedDockerfile) {
              const fromMatch = matchedDockerfile.content.match(
                /^FROM\s+(?:--platform=\S+\s+)?([a-zA-Z0-9_\-./]+(?::[a-zA-Z0-9_\-.]+)?)/im,
              );
              const imageName = fromMatch ? fromMatch[1]! : 'app';
              const dockerImgNodeId = createImageNodeId(imageName, matchedDockerfile.path);

              edges.push({
                from: svcNodeId,
                to: dockerImgNodeId,
                kind: 'requires',
                confidence: 'static-exact',
                evidence: {
                  file: file.path,
                  line: propLine,
                  snippetRef: `build: ${buildContext}`,
                  description: `Compose service ${svcName} builds image from ${matchedDockerfile.path}`,
                },
                fallback: 'none',
              });

              interface CopyRule {
                sources: string[];
                line: number;
                raw: string;
              }
              const copyRules: CopyRule[] = [];
              const { lines: dockerLines } = splitLines(matchedDockerfile.content);
              for (let idx = 0; idx < dockerLines.length; idx++) {
                const dLine = dockerLines[idx]!.trim();
                const dLineNum = idx + 1;
                const copyMatch = dLine.match(/^(?:COPY|ADD)\s+(?:--[a-z0-9_-]+=[^\s]+\s+)*(.*)$/i);
                if (copyMatch && copyMatch[1]) {
                  const rest = copyMatch[1].trim();
                  if (rest.startsWith('[') && rest.endsWith(']')) {
                    try {
                      const parts = JSON.parse(rest) as string[];
                      if (parts.length >= 2) {
                        copyRules.push({ sources: parts.slice(0, -1), line: dLineNum, raw: dLine });
                      }
                    } catch {
                      // ignore malformed
                    }
                  } else {
                    const parts = rest.split(/\s+/);
                    if (parts.length >= 2) {
                      copyRules.push({ sources: parts.slice(0, -1), line: dLineNum, raw: dLine });
                    }
                  }
                }
              }

              const dockerignorePath =
                contextDir === '.' ? '.dockerignore' : path.posix.join(contextDir, '.dockerignore');
              const dockerignoreFile = context.files.find((f) => f.path === dockerignorePath);
              const ignoreRules = dockerignoreFile
                ? splitLines(dockerignoreFile.content)
                    .lines.map((l) => l.trim())
                    .filter((l) => l && !l.startsWith('#'))
                : [];

              for (const codeFile of context.files) {
                if (
                  codeFile.language === 'javascript' ||
                  codeFile.language === 'typescript' ||
                  codeFile.language === 'python'
                ) {
                  const inContext =
                    contextDir === '.' ||
                    contextDir === '' ||
                    codeFile.path.startsWith(contextDir + '/');
                  if (!inContext) continue;

                  const relToContext =
                    contextDir === '.' || contextDir === ''
                      ? codeFile.path
                      : codeFile.path.slice(contextDir.length + 1);

                  if (
                    ignoreRules.length > 0 &&
                    matchesGitignore(relToContext, ignoreRules, false)
                  ) {
                    continue;
                  }

                  let matchedRule: CopyRule | undefined;
                  for (const rule of copyRules) {
                    for (const src of rule.sources) {
                      const cleanSrc = src.replace(/^\.\//, '').replace(/\/$/, '');
                      if (cleanSrc === '' || cleanSrc === '.') {
                        matchedRule = rule;
                        break;
                      }
                      if (relToContext === cleanSrc || relToContext.startsWith(cleanSrc + '/')) {
                        matchedRule = rule;
                        break;
                      }
                    }
                    if (matchedRule) break;
                  }

                  if (matchedRule) {
                    const modNodeId = createModuleNodeId(codeFile.path);
                    edges.push({
                      from: modNodeId,
                      to: dockerImgNodeId,
                      kind: 'requires',
                      confidence: 'static-heuristic',
                      evidence: {
                        file: matchedDockerfile.path,
                        line: matchedRule.line,
                        snippetRef: matchedRule.raw,
                        description: `Module ${codeFile.path} is copied into container image ${imageName}`,
                      },
                      fallback: 'none',
                    });
                  }
                }
              }
            } else {
              for (const codeFile of context.files) {
                if (
                  codeFile.language === 'javascript' ||
                  codeFile.language === 'typescript' ||
                  codeFile.language === 'python'
                ) {
                  const inContext =
                    contextDir === '.' ||
                    contextDir === '' ||
                    codeFile.path.startsWith(contextDir + '/');
                  if (inContext) {
                    const modNodeId = createModuleNodeId(codeFile.path);
                    edges.push({
                      from: modNodeId,
                      to: svcNodeId,
                      kind: 'requires',
                      confidence: 'static-heuristic',
                      evidence: {
                        file: file.path,
                        line: propLine,
                        snippetRef: `build: ${buildContext}`,
                        description: 'no Dockerfile resolved; assumed full build context',
                      },
                      fallback: 'none',
                    });
                  }
                }
              }
            }
          }

          // volumes: short & long object syntax
          if (propName === 'volumes' && prop.value && isSeq(prop.value)) {
            for (const volItem of prop.value.items) {
              const volLine = getYamlLine(volItem, lc, propLine);
              let hostPath = '';
              let volStr = '';
              if (isMap(volItem)) {
                hostPath = String(volItem.get('source') ?? '');
                volStr = `${hostPath}:${String(volItem.get('target') ?? '')}`;
              } else {
                volStr = getNodeString(volItem);
                hostPath = volStr.split(':')[0]?.trim() ?? '';
              }
              if (!hostPath) continue;

              const isCert = /(?:\.crt|\.pem|\.cert)$/i.test(hostPath);
              const isKey = /\.key$/i.test(hostPath);
              if (isCert || isKey) {
                const resolvedHost = path.posix.normalize(
                  composeDir === '.' ? hostPath : path.posix.join(composeDir, hostPath),
                );
                const candidate2 = hostPath.replace(/^\.\//, '');
                const matchedFile = context.files.find(
                  (f) => f.path === resolvedHost || f.path === candidate2,
                );
                const certNodeId = matchedFile
                  ? isCert
                    ? createCertNodeId(matchedFile.path, 0)
                    : createKeyNodeId(matchedFile.path, 0)
                  : isCert
                    ? createCertNodeId(hostPath, 0)
                    : createKeyNodeId(hostPath, 0);

                edges.push({
                  from: svcNodeId,
                  to: certNodeId,
                  kind: 'requires',
                  confidence: 'static-heuristic',
                  evidence: {
                    file: file.path,
                    line: volLine,
                    snippetRef: volStr,
                    description: `Compose service ${svcName} bind mounts certificate ${hostPath}`,
                  },
                  fallback: 'none',
                });
              }
            }
          }

          // secrets
          if (propName === 'secrets' && prop.value && isSeq(prop.value)) {
            for (const secItem of prop.value.items) {
              const secLine = getYamlLine(secItem, lc, propLine);
              const secRef = getNodeString(secItem);
              const secretFile = secretFileMap.get(secRef);
              if (secretFile) {
                const resolvedSec = path.posix.normalize(
                  composeDir === '.' ? secretFile : path.posix.join(composeDir, secretFile),
                );
                const isCert = /(?:\.crt|\.pem|\.cert)$/i.test(secretFile);
                const targetNodeId = isCert
                  ? createCertNodeId(resolvedSec, 0)
                  : createKeyNodeId(resolvedSec, 0);

                edges.push({
                  from: svcNodeId,
                  to: targetNodeId,
                  kind: 'requires',
                  confidence: 'static-exact',
                  evidence: {
                    file: file.path,
                    line: secLine,
                    snippetRef: `secret: ${secRef}`,
                    description: `Compose service ${svcName} mounts secret ${secRef} (${secretFile})`,
                  },
                  fallback: 'none',
                });
              }
            }
          }

          // depends_on
          if (propName === 'depends_on' && prop.value) {
            const depList: Array<{ name: string; line: number }> = [];
            if (isSeq(prop.value)) {
              for (const depItem of prop.value.items) {
                depList.push({
                  name: getNodeString(depItem),
                  line: getYamlLine(depItem, lc, propLine),
                });
              }
            } else if (isMap(prop.value)) {
              for (const depPair of prop.value.items) {
                depList.push({
                  name: getNodeString(depPair.key),
                  line: getYamlLine(depPair.key, lc, propLine),
                });
              }
            }
            for (const dep of depList) {
              if (!dep.name) continue;
              const toNodeId = dirMap.get(dep.name) ?? createServiceNodeId(file.path, dep.name);
              edges.push({
                from: svcNodeId,
                to: toNodeId,
                kind: 'requires',
                confidence: 'static-exact',
                evidence: {
                  file: file.path,
                  line: dep.line,
                  snippetRef: `depends_on: ${dep.name}`,
                  description: `Service ${svcName} depends_on ${dep.name}`,
                },
                fallback: 'none',
              });
            }
          }
        }
      }
    }

    return { nodes, edges, diagnostics };
  }
}
