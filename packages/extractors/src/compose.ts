import path from 'node:path';
import {
  Node,
  Edge,
  Diagnostic,
  createServiceNodeId,
  createImageNodeId,
  createCertNodeId,
  createKeyNodeId,
  createModuleNodeId,
} from '@timebomb/schema';
import { parseDocument, LineCounter, isMap, isSeq, isScalar } from 'yaml';
import { splitLines } from '@timebomb/parsers';
import { Extractor, ExtractorContext, ExtractionResult } from './types.js';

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

export class ComposeExtractor implements Extractor {
  public readonly name = 'compose';

  public extract(context: ExtractorContext): ExtractionResult {
    const nodes: Node[] = [];
    const edges: Edge[] = [];
    const diagnostics: Diagnostic[] = [];

    for (const file of context.files) {
      if (
        !file.path.includes('docker-compose') &&
        !file.path.includes('compose.yaml') &&
        !file.path.includes('compose.yml')
      ) {
        continue;
      }

      try {
        const lc = new LineCounter();
        const doc = parseDocument(file.content, { lineCounter: lc });
        if (!doc.contents || !isMap(doc.contents)) continue;

        const composeDir = path.posix.dirname(file.path);

        // Extract top-level secrets if defined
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

        const serviceNodeMap = new Map<string, { id: string; line: number }>();

        // 1. Traverse all services
        for (const svcPair of servicesItem.value.items) {
          if (!svcPair.key) continue;
          const svcName = getNodeString(svcPair.key);
          if (!svcName) continue;

          const svcLine = svcPair.key.range ? lc.linePos(svcPair.key.range[0]).line : 1;

          const svcNodeId = createServiceNodeId(file.path, svcName);
          serviceNodeMap.set(svcName, { id: svcNodeId, line: svcLine });

          nodes.push({
            id: svcNodeId,
            type: 'service',
            label: svcName,
            location: { file: file.path, startLine: svcLine, endLine: svcLine },
            env: 'prod',
            meta: { serviceName: svcName },
          });

          if (!isMap(svcPair.value)) continue;

          for (const prop of svcPair.value.items) {
            if (!prop.key) continue;
            const propName = getNodeString(prop.key);
            const propLine = prop.key.range ? lc.linePos(prop.key.range[0]).line : svcLine;

            // image: <ref>
            if (propName === 'image' && prop.value) {
              const imageRef = getNodeString(prop.value);
              if (imageRef) {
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
                  confidence: 'static-exact',
                  evidence: {
                    file: file.path,
                    line: propLine,
                    snippetRef: `image: ${imageRef}`,
                    description: `Compose service ${svcName} runs image ${imageRef}`,
                  },
                  fallback: 'none',
                });
              }
            }

            // build: <context> or build: { context, dockerfile }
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
              const dockerfilePath = path.posix.normalize(
                contextDir === '.' ? dockerfileName : path.posix.join(contextDir, dockerfileName),
              );

              // Find matching Dockerfile strictly within context
              const matchedDockerfile = context.files.find(
                (f) =>
                  f.path === dockerfilePath || (contextDir === '.' && f.path === dockerfileName),
              );

              if (matchedDockerfile) {
                // Find base image name from Dockerfile FROM instruction
                const fromMatch = matchedDockerfile.content.match(
                  /^FROM\s+([a-zA-Z0-9_\-./]+(?::[a-zA-Z0-9_\-.]+)?)/im,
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

                // Parse COPY/ADD instructions from Dockerfile
                interface CopyRule {
                  sources: string[];
                  destination: string;
                  line: number;
                  raw: string;
                }
                const copyRules: CopyRule[] = [];
                const { lines: dockerLines } = splitLines(matchedDockerfile.content);
                for (let idx = 0; idx < dockerLines.length; idx++) {
                  const dLine = dockerLines[idx]!.trim();
                  const dLineNum = idx + 1;
                  const copyMatch = dLine.match(
                    /^(?:COPY|ADD)\s+(?:--[a-z0-9_-]+=[^\s]+\s+)*(.*)$/i,
                  );
                  if (copyMatch && copyMatch[1]) {
                    const rest = copyMatch[1].trim();
                    if (rest.startsWith('[') && rest.endsWith(']')) {
                      try {
                        const parts = JSON.parse(rest) as string[];
                        if (parts.length >= 2) {
                          copyRules.push({
                            sources: parts.slice(0, -1),
                            destination: parts[parts.length - 1]!,
                            line: dLineNum,
                            raw: dLine,
                          });
                        }
                      } catch {
                        // ignore malformed JSON COPY syntax
                      }
                    } else {
                      const parts = rest.split(/\s+/);
                      if (parts.length >= 2) {
                        copyRules.push({
                          sources: parts.slice(0, -1),
                          destination: parts[parts.length - 1]!,
                          line: dLineNum,
                          raw: dLine,
                        });
                      }
                    }
                  }
                }

                // Check for .dockerignore
                const dockerignorePath =
                  contextDir === '.'
                    ? '.dockerignore'
                    : path.posix.join(contextDir, '.dockerignore');
                const dockerignoreFile = context.files.find((f) => f.path === dockerignorePath);
                const ignorePatterns = dockerignoreFile
                  ? splitLines(dockerignoreFile.content)
                      .lines.map((l) => l.trim())
                      .filter((l) => l && !l.startsWith('#'))
                  : [];

                // Connect only modules inside copied paths to dockerImgNodeId (module -> image requires)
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

                    const isIgnored = ignorePatterns.some((pattern) => {
                      const cleanPat = pattern.replace(/^\.\//, '').replace(/\/$/, '');
                      return (
                        relToContext === cleanPat ||
                        relToContext.startsWith(cleanPat + '/') ||
                        relToContext.endsWith(cleanPat)
                      );
                    });
                    if (isIgnored) continue;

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
                // No Dockerfile resolved; fall back to context-wide edges with static-heuristic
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

            // volumes: [ ... ]
            if (propName === 'volumes' && prop.value && isSeq(prop.value)) {
              for (const volItem of prop.value.items) {
                const volLine = volItem.range ? lc.linePos(volItem.range[0]).line : propLine;
                const volStr = getNodeString(volItem);
                const hostPath = volStr.split(':')[0]?.trim() ?? '';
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

            // secrets: [ ... ]
            if (propName === 'secrets' && prop.value && isSeq(prop.value)) {
              for (const secItem of prop.value.items) {
                const secLine = secItem.range ? lc.linePos(secItem.range[0]).line : propLine;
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

            // depends_on: [ ... ] or depends_on: { svc: { condition } }
            if (propName === 'depends_on' && prop.value) {
              const depList: Array<{ name: string; line: number }> = [];

              if (isSeq(prop.value)) {
                for (const depItem of prop.value.items) {
                  const line = depItem.range ? lc.linePos(depItem.range[0]).line : propLine;
                  depList.push({
                    name: getNodeString(depItem),
                    line,
                  });
                }
              } else if (isMap(prop.value)) {
                for (const depPair of prop.value.items) {
                  const line = depPair.key?.range
                    ? lc.linePos(depPair.key.range[0]).line
                    : propLine;
                  depList.push({
                    name: getNodeString(depPair.key),
                    line,
                  });
                }
              }

              for (const dep of depList) {
                if (!dep.name) continue;
                const toNodeId = createServiceNodeId(file.path, dep.name);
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
      } catch (err) {
        diagnostics.push({
          code: 'EXTRACTOR_SKIPPED_FILE',
          message: `Compose extractor failed to parse ${file.path}: ${err instanceof Error ? err.message : String(err)}`,
          file: file.path,
          severity: 'warning',
        });
      }
    }

    return { nodes, edges, diagnostics };
  }
}
