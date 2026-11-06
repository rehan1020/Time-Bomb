import { Node, Edge, createNodeId } from '@timebomb/schema';
import { parseAllDocuments } from 'yaml';
import { Extractor, ExtractorContext, ExtractionResult } from './types.js';

interface K8sManifest {
  apiVersion?: string;
  kind?: string;
  metadata?: { name?: string; namespace?: string };
  spec?: {
    template?: {
      spec?: {
        containers?: Array<{
          name: string;
          image?: string;
          env?: Array<{ name: string; valueFrom?: { secretKeyRef?: { name: string } } }>;
        }>;
      };
    };
  };
}

export class HelmK8sExtractor implements Extractor {
  public readonly name = 'helm-k8s';

  public extract(context: ExtractorContext): ExtractionResult {
    const nodes: Node[] = [];
    const edges: Edge[] = [];

    for (const file of context.files) {
      if (file.language !== 'yaml') continue;

      try {
        const docs = parseAllDocuments(file.content);
        for (const doc of docs) {
          const manifest = doc.toJS() as K8sManifest;
          if (!manifest?.kind || !manifest.metadata?.name) continue;

          const kind = manifest.kind;
          const name = manifest.metadata.name;
          const nodeType =
            kind === 'Service'
              ? 'service'
              : kind === 'Deployment'
                ? 'service'
                : kind === 'Secret'
                  ? 'key'
                  : 'external';

          const manifestNodeId = createNodeId(nodeType, file.path, 1, `${kind}:${name}`);
          nodes.push({
            id: manifestNodeId,
            type: nodeType,
            label: `${kind}/${name}`,
            location: { file: file.path, startLine: 1, endLine: 1 },
            env: 'prod',
            meta: { apiVersion: manifest.apiVersion, kind, name },
          });

          // Deployment containers -> secrets
          if (kind === 'Deployment' && manifest.spec?.template?.spec?.containers) {
            for (const container of manifest.spec.template.spec.containers) {
              if (container.env) {
                for (const envVar of container.env) {
                  const secretRef = envVar.valueFrom?.secretKeyRef?.name;
                  if (secretRef) {
                    const secretNodeId = createNodeId('key', file.path, 1, `Secret:${secretRef}`);
                    nodes.push({
                      id: secretNodeId,
                      type: 'key',
                      label: `Secret/${secretRef}`,
                      location: { file: file.path, startLine: 1, endLine: 1 },
                      env: 'prod',
                    });

                    edges.push({
                      from: manifestNodeId,
                      to: secretNodeId,
                      kind: 'requires',
                      confidence: 'static-exact',
                      evidence: {
                        file: file.path,
                        line: 1,
                        snippetRef: `secretKeyRef: ${secretRef}`,
                        description: `Deployment ${name} mounts secret ${secretRef}`,
                      },
                      fallback: 'none',
                    });
                  }
                }
              }
            }
          }
        }
      } catch {
        // Skip malformed YAML manifests softly
      }
    }

    return { nodes, edges };
  }
}
