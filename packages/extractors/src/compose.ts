import { Node, Edge, createNodeId } from '@timebomb/schema';
import { parse as parseYaml } from 'yaml';
import { Extractor, ExtractorContext, ExtractionResult } from './types.js';

interface ComposeService {
  image?: string;
  depends_on?: string[] | Record<string, unknown>;
  environment?: string[] | Record<string, string>;
  volumes?: string[];
}

interface ComposeFile {
  services?: Record<string, ComposeService>;
}

export class ComposeExtractor implements Extractor {
  public readonly name = 'compose';

  public extract(context: ExtractorContext): ExtractionResult {
    const nodes: Node[] = [];
    const edges: Edge[] = [];

    for (const file of context.files) {
      if (
        !file.path.includes('docker-compose') &&
        !file.path.includes('compose.yaml') &&
        !file.path.includes('compose.yml')
      ) {
        continue;
      }

      try {
        const doc = parseYaml(file.content) as ComposeFile;
        if (!doc?.services) continue;

        const serviceNodeMap = new Map<string, string>();

        // 1. Create service nodes
        for (const [svcName, svcConfig] of Object.entries(doc.services)) {
          const svcNodeId = createNodeId('service', file.path, 1, svcName);
          serviceNodeMap.set(svcName, svcNodeId);

          nodes.push({
            id: svcNodeId,
            type: 'service',
            label: svcName,
            location: { file: file.path, startLine: 1, endLine: 1 },
            env: 'prod',
            meta: { image: svcConfig.image },
          });

          // Service -> Image edge
          if (svcConfig.image) {
            const imgNodeId = createNodeId('image', file.path, 1, svcConfig.image);
            nodes.push({
              id: imgNodeId,
              type: 'image',
              label: svcConfig.image,
              location: { file: file.path, startLine: 1, endLine: 1 },
              env: 'prod',
            });

            edges.push({
              from: svcNodeId,
              to: imgNodeId,
              kind: 'requires',
              confidence: 'static-exact',
              evidence: {
                file: file.path,
                line: 1,
                snippetRef: `image: ${svcConfig.image}`,
                description: `Compose service ${svcName} runs image ${svcConfig.image}`,
              },
              fallback: 'none',
            });
          }
        }

        // 2. Service -> Service dependencies (depends_on)
        for (const [svcName, svcConfig] of Object.entries(doc.services)) {
          const fromNodeId = serviceNodeMap.get(svcName);
          if (!fromNodeId || !svcConfig.depends_on) continue;

          const depNames = Array.isArray(svcConfig.depends_on)
            ? svcConfig.depends_on
            : Object.keys(svcConfig.depends_on);

          for (const depName of depNames) {
            const toNodeId = serviceNodeMap.get(depName);
            if (toNodeId) {
              edges.push({
                from: fromNodeId,
                to: toNodeId,
                kind: 'requires',
                confidence: 'static-exact',
                evidence: {
                  file: file.path,
                  line: 1,
                  snippetRef: `depends_on: ${depName}`,
                  description: `Service ${svcName} depends_on ${depName}`,
                },
                fallback: 'none',
              });
            }
          }
        }
      } catch {
        // Skip malformed compose softly
      }
    }

    return { nodes, edges };
  }
}
