import path from 'node:path';
import {
  Node,
  Edge,
  Diagnostic,
  createK8sManifestNodeId,
  createServiceNodeId,
  createSecretNodeId,
  createConfigMapNodeId,
  createImageNodeId,
  createExternalNodeId,
} from '@rehan-shashi/timebomb-schema';
import { splitLines, safeParseYamlDocuments } from '@rehan-shashi/timebomb-parsers';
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
    jobTemplate?: {
      spec?: {
        template?: {
          metadata?: { labels?: Record<string, string> };
          spec?: K8sPodSpec;
        };
      };
    };
    template?: {
      metadata?: { labels?: Record<string, string> };
      spec?: K8sPodSpec;
    };
  } & K8sPodSpec;
}

interface K8sPodSpec {
  containers?: Array<K8sContainer>;
  initContainers?: Array<K8sContainer>;
  imagePullSecrets?: Array<{ name?: string }>;
  volumes?: Array<{
    name: string;
    secret?: { secretName?: string };
    configMap?: { name?: string };
    projected?: {
      sources?: Array<{
        secret?: { name?: string };
        configMap?: { name?: string };
      }>;
    };
  }>;
}

interface K8sContainer {
  name: string;
  image?: string;
  envFrom?: Array<{
    secretRef?: { name?: string };
    configMapRef?: { name?: string };
  }>;
  env?: Array<{
    name: string;
    valueFrom?: {
      secretKeyRef?: { name: string };
      configMapKeyRef?: { name: string };
    };
  }>;
}

function labelsMatch(
  selector: Record<string, string>,
  targetLabels: Record<string, string>,
): boolean {
  const entries = Object.entries(selector);
  if (entries.length === 0) return false;
  return entries.every(([k, v]) => targetLabels[k] === v);
}

export class HelmK8sExtractor implements Extractor {
  public readonly name = 'helm-k8s';

  public extract(context: ExtractorContext): ExtractionResult {
    const nodes: Node[] = [];
    const edges: Edge[] = [];
    const diagnostics: Diagnostic[] = [];

    // Namespace-scoped lookup maps
    const serviceNodesByNs = new Map<string, Map<string, string>>();
    const podWorkloadsByNs = new Map<
      string,
      Array<{ id: string; name: string; labels: Record<string, string> }>
    >();
    const pendingSelectors: Array<{
      svcId: string;
      svcName: string;
      namespace: string;
      selector: Record<string, string>;
      file: string;
      line: number;
    }> = [];

    const helmChartDirs = new Set<string>();

    // Pass 1: Detect Helm charts & Kustomize configs
    for (const file of context.files) {
      const baseName = file.path.split('/').pop()?.toLowerCase() ?? '';
      if (baseName === 'chart.yaml' || baseName === 'chart.yml') {
        const chartDir = path.posix.dirname(file.path);
        helmChartDirs.add(chartDir);
        const chartNodeId = createExternalNodeId(`helm:${chartDir}`, file.path);
        nodes.push({
          id: chartNodeId,
          type: 'external',
          label: `HelmChart/${chartDir === '.' ? 'root' : chartDir}`,
          location: { file: file.path, startLine: 1, endLine: 1 },
          env: 'prod',
        });
        diagnostics.push({
          code: 'HELM_TEMPLATE_NOT_RENDERED',
          message: `helm-template-not-rendered: Helm chart at "${chartDir}" contains Go templates evaluated statically only (helm binary never executed)`,
          file: file.path,
          line: 1,
          severity: 'info',
        });
      }

      if (baseName === 'kustomization.yaml' || baseName === 'kustomization.yml') {
        const { docs, diagnostics: yDiags } = safeParseYamlDocuments(file.content);
        for (const yd of yDiags) {
          diagnostics.push({
            code: 'YAML_PARSE_ERROR',
            message: yd.message,
            file: file.path,
            line: yd.line ?? 1,
            severity: 'warning',
          });
        }
        const doc = docs[0]?.toJS() as Record<string, unknown> | undefined;
        if (doc && (doc.patchesStrategicMerge || doc.patchesJson6902 || doc.patches)) {
          diagnostics.push({
            code: 'KUSTOMIZATION_PATCH_UNRESOLVED',
            message: `Kustomize patches in ${file.path} are not rendered dynamically; analyze kustomize build output for post-patch edges`,
            file: file.path,
            line: 1,
            severity: 'warning',
          });
        }
      }
    }

    // Pass 2: Extract Helm template static constructs (heuristic) & K8s YAML manifests
    for (const file of context.files) {
      const inHelmTemplate =
        Array.from(helmChartDirs).some((d) =>
          d === '.' ? file.path.startsWith('templates/') : file.path.startsWith(`${d}/templates/`),
        ) || file.path.includes('/templates/');

      if (inHelmTemplate && (file.path.endsWith('.yaml') || file.path.endsWith('.yml'))) {
        const { lines } = splitLines(file.content);
        const chartDir = Array.from(helmChartDirs).find((d) =>
          d === '.' ? file.path.startsWith('templates/') : file.path.startsWith(`${d}/templates/`),
        );
        const parentChartNodeId = createExternalNodeId(
          `helm:${chartDir ?? '.'}`,
          chartDir && chartDir !== '.' ? `${chartDir}/Chart.yaml` : 'Chart.yaml',
        );

        for (let i = 0; i < lines.length; i++) {
          const line = lines[i] ?? '';
          const lineNum = i + 1;

          // Static literal image: <img:tag> outside Go {{ }} template expressions
          const imgMatch = line.match(
            /^\s*-?\s*image:\s*['"]?([a-zA-Z0-9_\-./]+:[a-zA-Z0-9_\-.]+)['"]?\s*$/,
          );
          if (imgMatch && !line.includes('{{')) {
            const imgRef = imgMatch[1]!;
            const imgNodeId = createImageNodeId(imgRef, file.path);
            nodes.push({
              id: imgNodeId,
              type: 'image',
              label: imgRef,
              location: { file: file.path, startLine: lineNum, endLine: lineNum },
              env: 'prod',
            });
            edges.push({
              from: parentChartNodeId,
              to: imgNodeId,
              kind: 'requires',
              confidence: 'static-heuristic',
              evidence: {
                file: file.path,
                line: lineNum,
                snippetRef: line.trim(),
                description: `Helm template statically declares container image ${imgRef}`,
              },
              fallback: 'none',
            });
          }

          const secMatch = line.match(/^\s*secretName:\s*['"]?([a-zA-Z0-9_.-]+)['"]?\s*$/);
          if (secMatch && !line.includes('{{')) {
            const sName = secMatch[1]!;
            const secNodeId = createSecretNodeId(`Secret:${sName}`, file.path, lineNum);
            nodes.push({
              id: secNodeId,
              type: 'key',
              label: `Secret/${sName}`,
              location: { file: file.path, startLine: lineNum, endLine: lineNum },
              env: 'prod',
            });
            edges.push({
              from: parentChartNodeId,
              to: secNodeId,
              kind: 'requires',
              confidence: 'static-heuristic',
              evidence: {
                file: file.path,
                line: lineNum,
                snippetRef: line.trim(),
                description: `Helm template statically references Secret ${sName}`,
              },
              fallback: 'none',
            });
          }
        }
        continue;
      }

      if (file.language !== 'yaml') continue;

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

      for (const doc of docs) {
        const manifest = doc.toJS() as K8sManifest | null;
        if (!manifest?.kind || !manifest.metadata?.name) continue;

        const kind = manifest.kind;
        const name = manifest.metadata.name;
        const namespace = manifest.metadata.namespace ?? 'default';
        const docRange = doc.contents?.range;
        const docStartLine = docRange ? lc.linePos(docRange[0]).line : 1;

        const findLineForText = (text: string, startAfterLine = docStartLine): number => {
          const { lines } = splitLines(file.content);
          for (let idx = startAfterLine - 1; idx < lines.length; idx++) {
            if (lines[idx]?.includes(text)) {
              return idx + 1;
            }
          }
          return docStartLine;
        };

        const isWorkload = [
          'Deployment',
          'StatefulSet',
          'DaemonSet',
          'Job',
          'CronJob',
          'Pod',
        ].includes(kind);
        const nodeType =
          kind === 'Service' || isWorkload
            ? 'service'
            : kind === 'Ingress' || kind === 'IngressRoute'
              ? 'endpoint'
              : kind === 'Secret' || kind === 'ConfigMap'
                ? 'key'
                : 'external';

        const manifestNodeId = createK8sManifestNodeId(
          nodeType,
          file.path,
          docStartLine,
          `${namespace}/${kind}:${name}`,
        );

        nodes.push({
          id: manifestNodeId,
          type: nodeType,
          label: `${kind}/${name}`,
          location: { file: file.path, startLine: docStartLine, endLine: docStartLine },
          env: 'prod',
          meta: { apiVersion: manifest.apiVersion, kind, name, namespace },
        });

        if (kind === 'Service') {
          let nsSvcs = serviceNodesByNs.get(namespace);
          if (!nsSvcs) {
            nsSvcs = new Map();
            serviceNodesByNs.set(namespace, nsSvcs);
          }
          nsSvcs.set(name, manifestNodeId);

          const rawSel = manifest.spec?.selector;
          const selLabels =
            rawSel && 'matchLabels' in rawSel && rawSel.matchLabels
              ? (rawSel.matchLabels as Record<string, string>)
              : ((rawSel ?? {}) as Record<string, string>);
          pendingSelectors.push({
            svcId: manifestNodeId,
            svcName: name,
            namespace,
            selector: selLabels,
            file: file.path,
            line: docStartLine,
          });
        }

        if (isWorkload) {
          const podLabels =
            manifest.spec?.template?.metadata?.labels ??
            manifest.spec?.jobTemplate?.spec?.template?.metadata?.labels ??
            manifest.metadata.labels ??
            {};
          let nsWorkloads = podWorkloadsByNs.get(namespace);
          if (!nsWorkloads) {
            nsWorkloads = [];
            podWorkloadsByNs.set(namespace, nsWorkloads);
          }
          nsWorkloads.push({ id: manifestNodeId, name, labels: podLabels });
        }

        // Ingress -> Service (within same namespace)
        if ((kind === 'Ingress' || kind === 'IngressRoute') && manifest.spec?.rules) {
          for (const rule of manifest.spec.rules) {
            if (rule.http?.paths) {
              for (const pathObj of rule.http.paths) {
                const targetSvc = pathObj.backend?.service?.name ?? pathObj.backend?.serviceName;
                if (targetSvc) {
                  const nsSvcs = serviceNodesByNs.get(namespace);
                  const targetSvcNodeId =
                    nsSvcs?.get(targetSvc) ??
                    createServiceNodeId(file.path, `${namespace}/Service:${targetSvc}`);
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
                      description: `Ingress ${name} routes traffic to Service ${targetSvc} (ns: ${namespace})`,
                    },
                    fallback: 'none',
                  });
                }
              }
            }
          }
        }

        // PodSpec containers, initContainers, volumes, envFrom, imagePullSecrets
        const podSpec: K8sPodSpec | undefined =
          kind === 'Pod'
            ? manifest.spec
            : kind === 'CronJob'
              ? manifest.spec?.jobTemplate?.spec?.template?.spec
              : manifest.spec?.template?.spec;

        if (podSpec) {
          const allContainers = [...(podSpec.containers ?? []), ...(podSpec.initContainers ?? [])];
          for (const container of allContainers) {
            if (container.image) {
              const line = findLineForText(container.image);
              const imgNodeId = createImageNodeId(container.image, file.path);
              nodes.push({
                id: imgNodeId,
                type: 'image',
                label: container.image,
                location: { file: file.path, startLine: line, endLine: line },
                env: 'prod',
              });
              edges.push({
                from: manifestNodeId,
                to: imgNodeId,
                kind: 'requires',
                confidence: 'static-exact',
                evidence: {
                  file: file.path,
                  line,
                  snippetRef: `image: ${container.image}`,
                  description: `${kind} ${name} runs container image ${container.image}`,
                },
                fallback: 'none',
              });
            }

            for (const envF of container.envFrom ?? []) {
              const secRef = envF.secretRef?.name;
              if (secRef) {
                const line = findLineForText(secRef);
                const secretNodeId = createSecretNodeId(
                  `${namespace}/Secret:${secRef}`,
                  file.path,
                  line,
                );
                nodes.push({
                  id: secretNodeId,
                  type: 'key',
                  label: `Secret/${secRef}`,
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
                    snippetRef: `secretRef: ${secRef}`,
                    description: `${kind} ${name} loads envFrom secret ${secRef}`,
                  },
                  fallback: 'none',
                });
              }
            }

            for (const envVar of container.env ?? []) {
              const secretRef = envVar.valueFrom?.secretKeyRef?.name;
              if (secretRef) {
                const line = findLineForText(secretRef);
                const secretNodeId = createSecretNodeId(
                  `${namespace}/Secret:${secretRef}`,
                  file.path,
                  line,
                );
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
                    description: `${kind} ${name} references secret ${secretRef}`,
                  },
                  fallback: 'none',
                });
              }

              const configMapRef = envVar.valueFrom?.configMapKeyRef?.name;
              if (configMapRef) {
                const line = findLineForText(configMapRef);
                const cmNodeId = createConfigMapNodeId(
                  `${namespace}/ConfigMap:${configMapRef}`,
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
                    description: `${kind} ${name} references configMap ${configMapRef}`,
                  },
                  fallback: 'none',
                });
              }
            }
          }

          for (const ips of podSpec.imagePullSecrets ?? []) {
            if (!ips.name) continue;
            const line = findLineForText(ips.name);
            const secretNodeId = createSecretNodeId(
              `${namespace}/Secret:${ips.name}`,
              file.path,
              line,
            );
            nodes.push({
              id: secretNodeId,
              type: 'key',
              label: `Secret/${ips.name}`,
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
                snippetRef: `imagePullSecrets: ${ips.name}`,
                description: `${kind} ${name} uses imagePullSecret ${ips.name}`,
              },
              fallback: 'none',
            });
          }

          for (const vol of podSpec.volumes ?? []) {
            if (vol.secret?.secretName) {
              const sName = vol.secret.secretName;
              const line = findLineForText(sName);
              const secretNodeId = createSecretNodeId(
                `${namespace}/Secret:${sName}`,
                file.path,
                line,
              );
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
                  description: `${kind} ${name} mounts secret volume ${sName}`,
                },
                fallback: 'none',
              });
            }

            if (vol.configMap?.name) {
              const cmName = vol.configMap.name;
              const line = findLineForText(cmName);
              const cmNodeId = createConfigMapNodeId(
                `${namespace}/ConfigMap:${cmName}`,
                file.path,
                line,
              );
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
                  description: `${kind} ${name} mounts configMap volume ${cmName}`,
                },
                fallback: 'none',
              });
            }

            for (const src of vol.projected?.sources ?? []) {
              if (src.secret?.name) {
                const sName = src.secret.name;
                const line = findLineForText(sName);
                const secretNodeId = createSecretNodeId(
                  `${namespace}/Secret:${sName}`,
                  file.path,
                  line,
                );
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
                    snippetRef: `projected secret: ${sName}`,
                    description: `${kind} ${name} mounts projected secret ${sName}`,
                  },
                  fallback: 'none',
                });
              }
            }
          }
        }
      }
    }

    // Pass 3: Resolve Service -> Workload selectors strictly within same namespace
    for (const sel of pendingSelectors) {
      const candidates = podWorkloadsByNs.get(sel.namespace) ?? [];
      const matched = candidates.filter((w) => labelsMatch(sel.selector, w.labels));
      if (matched.length > 1) {
        diagnostics.push({
          code: 'K8S_SELECTOR_AMBIGUOUS',
          message: `Service ${sel.svcName} selector in namespace "${sel.namespace}" matched ${matched.length} workloads`,
          file: sel.file,
          line: sel.line,
          severity: 'info',
        });
      }
      for (const target of matched) {
        edges.push({
          from: sel.svcId,
          to: target.id,
          kind: 'requires',
          confidence: 'static-exact',
          evidence: {
            file: sel.file,
            line: sel.line,
            snippetRef: `Service/${sel.svcName} selector -> ${target.name}`,
            description: `Service ${sel.svcName} routes via label selector to ${target.name} in namespace ${sel.namespace}`,
          },
          fallback: 'none',
        });
      }
    }

    return { nodes, edges, diagnostics };
  }
}
