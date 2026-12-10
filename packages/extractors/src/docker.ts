import path from 'node:path';
import {
  Node,
  Edge,
  Diagnostic,
  createImageNodeId,
  createCertNodeId,
  createKeyNodeId,
} from '@timebomb/schema';
import { splitLines } from '@timebomb/parsers';
import { Extractor, ExtractorContext, ExtractionResult } from './types.js';

export class DockerExtractor implements Extractor {
  public readonly name = 'docker';

  public extract(context: ExtractorContext): ExtractionResult {
    const nodes: Node[] = [];
    const edges: Edge[] = [];
    const diagnostics: Diagnostic[] = [];
    const maxLineLength = context.config?.limits?.maxLineLength ?? 20000;

    for (const file of context.files) {
      if (file.language !== 'dockerfile') continue;

      const { lines } = splitLines(file.content);
      let currentImageId: string | null = null;

      for (let i = 0; i < lines.length; i++) {
        const rawLine = lines[i] ?? '';
        if (rawLine.length > maxLineLength) continue;
        const line = rawLine.trim();
        const lineNum = i + 1;

        // FROM base-image
        if (line.toUpperCase().startsWith('FROM ')) {
          const match = line.match(/^FROM\s+([a-zA-Z0-9_\-./]+(?::[a-zA-Z0-9_\-.]+)?)/i);
          if (match && match[1]) {
            const imageName = match[1];
            currentImageId = createImageNodeId(imageName, file.path);

            nodes.push({
              id: currentImageId,
              type: 'image',
              label: imageName,
              location: { file: file.path, startLine: lineNum, endLine: lineNum },
              env: 'prod',
              meta: { rawInstruction: line },
            });
          }
        }

        // COPY or ADD cert/key paths
        if (
          (line.toUpperCase().startsWith('COPY ') || line.toUpperCase().startsWith('ADD ')) &&
          currentImageId
        ) {
          const match = line.match(/^(?:COPY|ADD)\s+([^\s]+)\s+([^\s]+)/i);
          if (match && match[1]) {
            const srcPath = match[1];
            const isCert = /(?:\.crt|\.pem|\.cert)$/i.test(srcPath);
            const isKey = /\.key$/i.test(srcPath);

            if (isCert || isKey) {
              const dockerDir = path.posix.dirname(file.path);
              const candidate1 = path.posix.normalize(
                dockerDir === '.' ? srcPath : path.posix.join(dockerDir, srcPath),
              );
              const candidate2 = srcPath.replace(/^\.\//, '');

              const matchedFile = context.files.find(
                (f) => f.path === candidate1 || f.path === candidate2,
              );

              if (matchedFile) {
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
                  meta: { copiedTo: match[2] },
                });

                edges.push({
                  from: currentImageId,
                  to: targetNodeId,
                  kind: 'requires',
                  confidence: 'static-heuristic',
                  evidence: {
                    file: file.path,
                    line: lineNum,
                    snippetRef: line,
                    description: `Dockerfile copies certificate asset ${srcPath} into image`,
                  },
                  fallback: 'none',
                });
              } else {
                // Cannot be resolved in repo files -> unresolved node with heuristic confidence
                const unresolvedNodeId = isCert
                  ? createCertNodeId(srcPath, 0)
                  : createKeyNodeId(srcPath, 0);

                nodes.push({
                  id: unresolvedNodeId,
                  type: isCert ? 'cert' : 'key',
                  label: srcPath,
                  location: { file: file.path, startLine: lineNum, endLine: lineNum },
                  env: 'prod',
                  meta: { copiedTo: match[2], unresolved: true },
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
