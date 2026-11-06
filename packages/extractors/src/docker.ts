import { Node, Edge, createNodeId } from '@timebomb/schema';
import { Extractor, ExtractorContext, ExtractionResult } from './types.js';

export class DockerExtractor implements Extractor {
  public readonly name = 'docker';

  public extract(context: ExtractorContext): ExtractionResult {
    const nodes: Node[] = [];
    const edges: Edge[] = [];

    for (const file of context.files) {
      if (file.language !== 'dockerfile') continue;

      const lines = file.content.split('\n');
      let currentImageId: string | null = null;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]?.trim() ?? '';
        const lineNum = i + 1;

        // FROM base-image
        if (line.toUpperCase().startsWith('FROM ')) {
          const match = line.match(/^FROM\s+([a-zA-Z0-9_\-./]+(?::[a-zA-Z0-9_\-.]+)?)/i);
          if (match && match[1]) {
            const imageName = match[1];
            currentImageId = createNodeId('image', file.path, lineNum, imageName);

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

        // COPY cert/key paths
        if (line.toUpperCase().startsWith('COPY ') && currentImageId) {
          const match = line.match(/^COPY\s+([^\s]+)\s+([^\s]+)/i);
          if (match && match[1]) {
            const srcPath = match[1];
            const isCertOrKey = /(?:\.crt|\.pem|\.key|\.cert)$/i.test(srcPath);

            if (isCertOrKey) {
              const certNodeId = createNodeId('cert', srcPath, 1, srcPath);
              nodes.push({
                id: certNodeId,
                type: 'cert',
                label: srcPath,
                location: { file: file.path, startLine: lineNum, endLine: lineNum },
                env: 'prod',
                meta: { copiedTo: match[2] },
              });

              edges.push({
                from: currentImageId,
                to: certNodeId,
                kind: 'requires',
                confidence: 'static-exact',
                evidence: {
                  file: file.path,
                  line: lineNum,
                  snippetRef: line,
                  description: `Dockerfile copies certificate asset ${srcPath} into image`,
                },
                fallback: 'none',
              });
            }
          }
        }
      }
    }

    return { nodes, edges };
  }
}
