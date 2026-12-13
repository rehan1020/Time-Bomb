import path from 'node:path';
import {
  Node,
  Edge,
  Diagnostic,
  createImageNodeId,
  createCertNodeId,
  createKeyNodeId,
  createExternalNodeId,
  createSecretNodeId,
} from '@rehan-shashi/timebomb-schema';
import { matchesGlob } from '@rehan-shashi/timebomb-core';
import { splitLines } from '@rehan-shashi/timebomb-parsers';
import { Extractor, ExtractorContext, ExtractionResult } from './types.js';

interface LogicalInstruction {
  text: string;
  startLine: number;
  endLine: number;
}

/**
 * Joins Dockerfile line continuations, respects `# escape=...` directives,
 * and skips heredoc bodies (`<<EOF ... EOF`) so embedded shell text is never parsed as instructions.
 */
function parseDockerfileInstructions(content: string, maxLineLength: number): LogicalInstruction[] {
  const { lines } = splitLines(content);
  let escapeChar = '\\';
  let startIdx = 0;

  // Inspect leading parser directives (# escape=` or # syntax=...)
  while (startIdx < lines.length) {
    const t = lines[startIdx]!.trim();
    const escMatch = t.match(/^#\s*escape\s*=\s*(.|`)$/i);
    if (escMatch) {
      escapeChar = escMatch[1]!;
      startIdx++;
      continue;
    }
    if (t.startsWith('#')) {
      startIdx++;
      continue;
    }
    break;
  }

  const instructions: LogicalInstruction[] = [];
  let heredocEnd: string | null = null;
  let currentParts: string[] = [];
  let instrStartLine = 0;

  for (let i = startIdx; i < lines.length; i++) {
    const rawLine = lines[i] ?? '';
    if (rawLine.length > maxLineLength) continue;
    const lineNum = i + 1;

    if (heredocEnd !== null) {
      if (rawLine.trim() === heredocEnd) {
        heredocEnd = null;
      }
      continue;
    }

    const trimmed = rawLine.trim();
    if (!trimmed || (currentParts.length === 0 && trimmed.startsWith('#'))) {
      continue;
    }

    if (currentParts.length === 0) {
      instrStartLine = lineNum;
    }

    const hasContinuation =
      trimmed.endsWith(escapeChar) && !trimmed.endsWith(escapeChar + escapeChar);
    const cleanPart = hasContinuation ? trimmed.slice(0, -1).trimEnd() : trimmed;
    currentParts.push(cleanPart);

    if (!hasContinuation) {
      const fullText = currentParts.join(' ');
      instructions.push({ text: fullText, startLine: instrStartLine, endLine: lineNum });
      currentParts = [];

      // Enter heredoc mode if instruction opens <<EOF / <<-EOF / <<'EOF'
      const hdMatch = fullText.match(/<<-?\s*['"]?([A-Za-z0-9_]+)['"]?(?:\s|$)/);
      if (hdMatch) {
        heredocEnd = hdMatch[1]!;
      }
    }
  }

  if (currentParts.length > 0) {
    instructions.push({
      text: currentParts.join(' '),
      startLine: instrStartLine,
      endLine: lines.length,
    });
  }

  return instructions;
}

export class DockerExtractor implements Extractor {
  public readonly name = 'docker';

  public extract(context: ExtractorContext): ExtractionResult {
    const nodes: Node[] = [];
    const edges: Edge[] = [];
    const diagnostics: Diagnostic[] = [];
    const maxLineLength = context.config?.limits?.maxLineLength ?? 20000;

    for (const file of context.files) {
      if (file.language !== 'dockerfile') continue;

      const instructions = parseDockerfileInstructions(file.content, maxLineLength);
      const argVars = new Map<string, string>();
      const stageImageMap = new Map<string, string>();
      let currentImageId: string | null = null;
      let currentWorkdir = '/';

      const expandVars = (raw: string): string =>
        raw.replace(/\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?/g, (m, k) =>
          argVars.has(k) ? argVars.get(k)! : m,
        );

      for (const instr of instructions) {
        const line = instr.text.trim();
        const lineNum = instr.startLine;
        const upper = line.toUpperCase();

        // ARG / ENV defaults within file
        if (upper.startsWith('ARG ') || upper.startsWith('ENV ')) {
          const kvMatch = line.match(/^(?:ARG|ENV)\s+([A-Za-z_][A-Za-z0-9_]*)(?:=(.*))?$/i);
          if (kvMatch && kvMatch[1] && kvMatch[2] !== undefined) {
            argVars.set(kvMatch[1], kvMatch[2].trim().replace(/^['"]|['"]$/g, ''));
          }
          continue;
        }

        // WORKDIR tracking
        if (upper.startsWith('WORKDIR ')) {
          const wd = expandVars(line.slice(8).trim());
          currentWorkdir = wd.startsWith('/')
            ? path.posix.normalize(wd)
            : path.posix.join(currentWorkdir, wd);
          continue;
        }

        // FROM [--platform=...] <image> [AS <stage>]
        if (upper.startsWith('FROM ')) {
          const match = line.match(
            /^FROM\s+(?:--platform=\S+\s+)?([^\s]+)(?:\s+AS\s+([a-zA-Z0-9_.-]+))?/i,
          );
          if (match && match[1]) {
            const expandedRef = expandVars(match[1]);
            const stageName = match[2];
            if (expandedRef.toLowerCase() === 'scratch') {
              currentImageId = createImageNodeId('scratch', file.path);
              continue;
            }
            const canonicalImgRef = expandedRef.split('@')[0]!;
            currentImageId = createImageNodeId(canonicalImgRef, file.path);
            if (stageName) {
              stageImageMap.set(stageName, currentImageId);
            }

            nodes.push({
              id: currentImageId,
              type: 'image',
              label: canonicalImgRef,
              location: { file: file.path, startLine: lineNum, endLine: instr.endLine },
              env: 'prod',
              meta: { rawInstruction: line, ...(stageName ? { stageName } : {}) },
            });
          }
          continue;
        }

        // BuildKit --mount=type=secret,id=... inside RUN
        if (upper.startsWith('RUN ') && line.includes('--mount=') && currentImageId) {
          const secretMatch = line.match(/--mount=[^\s]*type=secret[^\s]*id=([A-Za-z0-9_.-]+)/);
          if (secretMatch && secretMatch[1]) {
            const secId = secretMatch[1];
            const secNodeId = createSecretNodeId(`buildkit:${secId}`, file.path, lineNum);
            nodes.push({
              id: secNodeId,
              type: 'key',
              label: `Secret/${secId}`,
              location: { file: file.path, startLine: lineNum, endLine: instr.endLine },
              env: 'prod',
            });
            edges.push({
              from: currentImageId,
              to: secNodeId,
              kind: 'requires',
              confidence: 'static-heuristic',
              evidence: {
                file: file.path,
                line: lineNum,
                endLine: instr.endLine,
                snippetRef: line,
                description: `Dockerfile BuildKit mount consumes secret "${secId}"`,
              },
              fallback: 'none',
            });
          }
          continue;
        }

        // COPY or ADD
        if ((upper.startsWith('COPY ') || upper.startsWith('ADD ')) && currentImageId) {
          const isAdd = upper.startsWith('ADD ');
          const flagsMatch = line.match(/^(?:COPY|ADD)\s+((?:--[a-z0-9_-]+=\S+\s+)*)(.+)$/i);
          if (!flagsMatch) continue;
          const flagStr = flagsMatch[1] ?? '';
          const argsStr = flagsMatch[2]?.trim() ?? '';

          const fromStageMatch = flagStr.match(/--from=([^\s]+)/i);
          if (fromStageMatch && fromStageMatch[1]) {
            const parentStage = fromStageMatch[1];
            const parentImgId = stageImageMap.get(parentStage);
            if (parentImgId && parentImgId !== currentImageId) {
              edges.push({
                from: currentImageId,
                to: parentImgId,
                kind: 'requires',
                confidence: 'static-heuristic',
                evidence: {
                  file: file.path,
                  line: lineNum,
                  endLine: instr.endLine,
                  snippetRef: line,
                  description: `Dockerfile multi-stage COPY --from=${parentStage}`,
                },
                fallback: 'none',
              });
            }
            continue;
          }

          const parts = argsStr.split(/\s+/);
          if (parts.length < 2) continue;
          const dest = parts[parts.length - 1]!;
          const sources = parts.slice(0, -1);

          for (const rawSrc of sources) {
            const srcPath = expandVars(rawSrc);

            // External remote URL ADD: record external node, ZERO network fetch
            if (isAdd && /^https?:\/\//i.test(srcPath)) {
              const extNodeId = createExternalNodeId(srcPath, file.path);
              nodes.push({
                id: extNodeId,
                type: 'external',
                label: srcPath,
                location: { file: file.path, startLine: lineNum, endLine: instr.endLine },
                env: 'prod',
                meta: { destination: dest },
              });
              edges.push({
                from: currentImageId,
                to: extNodeId,
                kind: 'requires',
                confidence: 'static-heuristic',
                evidence: {
                  file: file.path,
                  line: lineNum,
                  endLine: instr.endLine,
                  snippetRef: line,
                  description: `Dockerfile ADD fetches external URL ${srcPath} (not fetched offline)`,
                },
                fallback: 'none',
              });
              continue;
            }

            const isCert = /(?:\.crt|\.pem|\.cert)$/i.test(srcPath);
            const isKey = /\.key$/i.test(srcPath);

            if (isCert || isKey) {
              const dockerDir = path.posix.dirname(file.path);
              const candidate1 = path.posix.normalize(
                dockerDir === '.' ? srcPath : path.posix.join(dockerDir, srcPath),
              );
              const candidate2 = srcPath.replace(/^\.\//, '');

              const matchedFiles = srcPath.includes('*')
                ? context.files.filter((f) => matchesGlob(f.path, candidate2))
                : context.files.filter((f) => f.path === candidate1 || f.path === candidate2);

              if (matchedFiles.length > 0) {
                for (const matchedFile of matchedFiles) {
                  const targetNodeId = isCert
                    ? createCertNodeId(matchedFile.path, 0)
                    : createKeyNodeId(matchedFile.path, 0);

                  nodes.push({
                    id: targetNodeId,
                    type: isCert ? 'cert' : 'key',
                    label: matchedFile.path,
                    location: {
                      file: matchedFile.path,
                      startLine: 1,
                      endLine: splitLines(matchedFile.content).lines.length,
                    },
                    env: 'prod',
                    meta: { copiedTo: dest },
                  });

                  edges.push({
                    from: currentImageId,
                    to: targetNodeId,
                    kind: 'requires',
                    confidence: 'static-heuristic',
                    evidence: {
                      file: file.path,
                      line: lineNum,
                      endLine: instr.endLine,
                      snippetRef: line,
                      description: `Dockerfile copies certificate asset ${srcPath} into image`,
                    },
                    fallback: 'none',
                  });
                }
              } else {
                const unresolvedNodeId = isCert
                  ? createCertNodeId(srcPath, 0)
                  : createKeyNodeId(srcPath, 0);

                nodes.push({
                  id: unresolvedNodeId,
                  type: isCert ? 'cert' : 'key',
                  label: srcPath,
                  location: { file: file.path, startLine: lineNum, endLine: instr.endLine },
                  env: 'prod',
                  meta: { copiedTo: dest, unresolved: true },
                });

                diagnostics.push({
                  code: 'EXTRACTOR_UNRESOLVED_ASSET',
                  message: `Dockerfile references unresolved certificate asset ${srcPath}`,
                  file: file.path,
                  line: lineNum,
                  severity: 'warning',
                });

                edges.push({
                  from: currentImageId,
                  to: unresolvedNodeId,
                  kind: 'requires',
                  confidence: 'static-heuristic',
                  evidence: {
                    file: file.path,
                    line: lineNum,
                    endLine: instr.endLine,
                    snippetRef: line,
                    description: `Dockerfile references unresolved certificate asset ${srcPath}`,
                  },
                  fallback: 'none',
                });
              }
            }
          }
        }
      }
    }

    return { nodes, edges, diagnostics };
  }
}
