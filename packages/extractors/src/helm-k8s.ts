import {
  Node,
  Edge,
  createK8sManifestNodeId,
  createServiceNodeId,
  createSecretNodeId,
  createConfigMapNodeId,
} from '@timebomb/schema';
import { parseAllDocuments, LineCounter } from 'yaml';
import { splitLines } from '@timebomb/parsers';
import { Extractor, ExtractorContext, ExtractionResult } from './types.js';

interface K8sManifest {
  apiVersion?: string;
  kind?: string;
  metadata?: { name?: string; namespace?: string; labels?: Record<string, string> };
  spec?: {
    rules?: Array<{
      http?: {
        paths?: Array<{
          backend?: {
            service?: { name?: string };
            serviceName?: string;
          };
        }>;
      };
    }>;
    selector?: Record<string, string> | { matchLabels?: Record<string, string> };
    template?: {
      metadata?: { labels?: Record<string, string> };
      spec?: {
        containers?: Array<{
          name: string;
          image?: string;
          env?: Array<{
            name: string;
            valueFrom?: {
              secretKeyRef?: { name: string };
              configMapKeyRef?: { name: string };
            };
          }>;
        }>;
        volumes?: Array<{
          name: string;
          secret?: { secretName?: string };
          configMap?: { name?: string };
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

    const serviceNodes = new Map<string, string>(); // name -> nodeId
    const deploymentNodes = new Map<string, string>(); // name -> nodeId

    for (const file of context.files) {
      if (file.language !== 'yaml') continue;

      try {
        const lc = new LineCounter();
        const docs = parseAllDocuments(file.content, { lineCounter: lc });

        for (const doc of docs) {
          const manifest = doc.toJS() as K8sManifest;
          if (!manifest?.kind || !manifest.metadata?.name) continue;

          const kind = manifest.kind;
          const name = manifest.metadata.name;
          const docRange = doc.contents?.range;
          const docStartLine = docRange ? lc.linePos(docRange[0]).line : 1;

          // Helper to find key line in raw yaml
          const findLineForText = (text: string, startAfterLine = docStartLine): number => {
            const { lines } = splitLines(file.content);
            for (let idx = startAfterLine - 1; idx < lines.length; idx++) {
              if (lines[idx]?.includes(text)) {
                return idx + 1;
              }
            }
            return docStartLine;
          };

          const nodeType =
            kind === 'Service'
              ? 'service'
              : kind === 'Deployment'
                ? 'service'
                : kind === 'Ingress'
                  ? 'endpoint'
                  : kind === 'Secret' || kind === 'ConfigMap'
                    ? 'key'
                    : 'external';

          const manifestNodeId = createK8sManifestNodeId(
            nodeType,
            file.path,
            docStartLine,
            `${kind}:${name}`,
          );

          if (kind === 'Service') {
            serviceNodes.set(name, manifestNodeId);
          } else if (kind === 'Deployment') {
            deploymentNodes.set(name, manifestNodeId);
          }

          nodes.push({
            id: manifestNodeId,
            type: nodeType,
            label: `${kind}/${name}`,
            location: { file: file.path, startLine: docStartLine, endLine: docStartLine },
            env: 'prod',
            meta: { apiVersion: manifest.apiVersion, kind, name },
          });

          // Ingress -> Service
          if (kind === 'Ingress' && manifest.spec?.rules) {
            for (const rule of manifest.spec.rules) {
              if (rule.http?.paths) {
                for (const pathObj of rule.http.paths) {
                  const targetSvc = pathObj.backend?.service?.name ?? pathObj.backend?.serviceName;
                  if (targetSvc) {
                    const targetSvcNodeId =
                      serviceNodes.get(targetSvc) ??
                      createServiceNodeId(file.path, `Service:${targetSvc}`);

                    const line = findLineForText(targetSvc);
                    edges.push({
                      from: manifestNodeId,
                      to: targetSvcNodeId,
                      kind: 'requires',
                      confidence: 'static-exact',
                      evidence: {
                        file: file.path,
                        line,
                        snippetRef: `service: ${targetSvc}`,
                        description: `Ingress ${name} routes traffic to Service ${targetSvc}`,
                      },
                      fallback: 'none',
                    });
                  }
                }
              }
            }
          }

          // Service -> Deployment
          if (kind === 'Service') {
            const depNodeId = deploymentNodes.get(name);
            if (depNodeId) {
              edges.push({
                from: manifestNodeId,
                to: depNodeId,
                kind: 'requires',
                confidence: 'static-exact',
                evidence: {
                  file: file.path,
                  line: docStartLine,
                  snippetRef: `Service/${name} -> Deployment/${name}`,
                  description: `Service ${name} directs traffic to Deployment ${name}`,
                },
                fallback: 'none',
              });
            }
          }

          // Deployment containers -> secrets & configMaps
          if (kind === 'Deployment') {
            const containers = manifest.spec?.template?.spec?.containers ?? [];
            for (const container of containers) {
              if (container.env) {
                for (const envVar of container.env) {
                  const secretRef = envVar.valueFrom?.secretKeyRef?.name;
                  if (secretRef) {
                    const line = findLineForText(secretRef);
                    const secretNodeId = createSecretNodeId(`Secret:${secretRef}`, file.path, line);
                    nodes.push({
                      id: secretNodeId,
                      type: 'key',
                      label: `Secret/${secretRef}`,
                      location: { file: file.path, startLine: line, endLine: line },
                      env: 'prod',
                    });

                    edges.push({
                      from: manifestNodeId,
                      to: secretNodeId,
                      kind: 'requires',
                      confidence: 'static-exact',
                      evidence: {
                        file: file.path,
                        line,
                        snippetRef: `secretKeyRef: ${secretRef}`,
                        description: `Deployment ${name} references secret ${secretRef}`,
                      },
                      fallback: 'none',
                    });
                  }

                  const configMapRef = envVar.valueFrom?.configMapKeyRef?.name;
                  if (configMapRef) {
                    const line = findLineForText(configMapRef);
                    const cmNodeId = createConfigMapNodeId(
                      `ConfigMap:${configMapRef}`,
                      file.path,
                      line,
                    );
                    nodes.push({
                      id: cmNodeId,
                      type: 'key',
                      label: `ConfigMap/${configMapRef}`,
                      location: { file: file.path, startLine: line, endLine: line },
                      env: 'prod',
                    });

                    edges.push({
                      from: manifestNodeId,
                      to: cmNodeId,
                      kind: 'requires',
                      confidence: 'static-exact',
                      evidence: {
                        file: file.path,
                        line,
                        snippetRef: `configMapKeyRef: ${configMapRef}`,
                        description: `Deployment ${name} references configMap ${configMapRef}`,
                      },
                      fallback: 'none',
                    });
                  }
                }
              }
            }

            // Deployment volume mounts for Secret and ConfigMap
            const volumes = manifest.spec?.template?.spec?.volumes ?? [];
            for (const vol of volumes) {
              if (vol.secret?.secretName) {
                const sName = vol.secret.secretName;
                const line = findLineForText(sName);
                const secretNodeId = createSecretNodeId(`Secret:${sName}`, file.path, line);
                nodes.push({
                  id: secretNodeId,
                  type: 'key',
                  label: `Secret/${sName}`,
                  location: { file: file.path, startLine: line, endLine: line },
                  env: 'prod',
                });

                edges.push({
                  from: manifestNodeId,
                  to: secretNodeId,
                  kind: 'requires',
                  confidence: 'static-exact',
                  evidence: {
                    file: file.path,
                    line,
                    snippetRef: `secret: ${sName}`,
                    description: `Deployment ${name} mounts secret volume ${sName}`,
                  },
                  fallback: 'none',
                });
              }

              if (vol.configMap?.name) {
                const cmName = vol.configMap.name;
                const line = findLineForText(cmName);
                const cmNodeId = createConfigMapNodeId(`ConfigMap:${cmName}`, file.path, line);
                nodes.push({
                  id: cmNodeId,
                  type: 'key',
                  label: `ConfigMap/${cmName}`,
                  location: { file: file.path, startLine: line, endLine: line },
                  env: 'prod',
                });

                edges.push({
                  from: manifestNodeId,
                  to: cmNodeId,
                  kind: 'requires',
                  confidence: 'static-exact',
                  evidence: {
                    file: file.path,
                    line,
                    snippetRef: `configMap: ${cmName}`,
                    description: `Deployment ${name} mounts configMap volume ${cmName}`,
                  },
                  fallback: 'none',
                });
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
