import path from 'node:path';
import {
  Node,
  Edge,
  Diagnostic,
  compareCodepoints,
  createWorkflowNodeId,
  createJobNodeId,
  createActionNodeId,
  createCronNodeId,
  createImageNodeId,
} from '@rehan-shashi/timebomb-schema';
import { safeParseYamlDocuments } from '@rehan-shashi/timebomb-parsers';
import { Extractor, ExtractorContext, ExtractionResult } from './types.js';

interface WorkflowJob {
  name?: string;
  needs?: string[] | string;
  uses?: string;
  'runs-on'?: string | string[];
  container?: string | { image?: string };
  services?: Record<string, { image?: string }>;
  steps?: Array<{ uses?: string; name?: string }>;
}

interface WorkflowDoc {
  name?: string;
  on?: {
    schedule?: Array<{ cron?: string }>;
    [key: string]: unknown;
  };
  jobs?: Record<string, WorkflowJob>;
  runs?: {
    using?: string;
    steps?: Array<{ uses?: string; name?: string }>;
  };
}

function getWfName(doc: WorkflowDoc, filePath: string): string {
  return (
    doc.name ??
    filePath
      .split('/')
      .pop()
      ?.replace(/\.ya?ml$/, '') ??
    'workflow'
  );
}

export class CiExtractor implements Extractor {
  public readonly name = 'ci';

  public extract(context: ExtractorContext): ExtractionResult {
    const nodes: Node[] = [];
    const edges: Edge[] = [];
    const diagnostics: Diagnostic[] = [];

    // Pre-index workflow node IDs by file path so reusable workflow edges resolve deterministically
    const workflowIdByPath = new Map<string, string>();
    for (const file of context.files) {
      const lower = file.path.toLowerCase();
      const isWf = lower.includes('.github/workflows');
      const isComposite =
        lower.endsWith('/action.yml') ||
        lower.endsWith('/action.yaml') ||
        lower === 'action.yml' ||
        lower === 'action.yaml';
      if (!isWf && !isComposite) continue;

      const { docs } = safeParseYamlDocuments(file.content);
      const doc = (docs[0]?.toJS() as WorkflowDoc | null) ?? {};
      const name = getWfName(doc, file.path);
      workflowIdByPath.set(file.path, createWorkflowNodeId(file.path, name));
    }

    for (const file of context.files) {
      const lower = file.path.toLowerCase();
      const isWf = lower.includes('.github/workflows');
      const isComposite =
        lower.endsWith('/action.yml') ||
        lower.endsWith('/action.yaml') ||
        lower === 'action.yml' ||
        lower === 'action.yaml';
      if (!isWf && !isComposite) continue;

      const { docs, diagnostics: yDiags } = safeParseYamlDocuments(file.content);
      for (const yd of yDiags) {
        diagnostics.push({
          code: /duplicate/i.test(yd.message) ? 'YAML_DUPLICATE_KEY' : 'YAML_PARSE_ERROR',
          message: yd.message,
          file: file.path,
          line: yd.line ?? 1,
          severity: yd.severity === 'error' ? 'warning' : yd.severity,
        });
      }

      const doc = docs[0]?.toJS() as WorkflowDoc | null;
      if (!doc) continue;

      const wfName = getWfName(doc, file.path);
      const wfNodeId = workflowIdByPath.get(file.path) ?? createWorkflowNodeId(file.path, wfName);

      // Composite / JS Action (`action.yml`)
      if (isComposite && doc.runs) {
        nodes.push({
          id: wfNodeId,
          type: 'workflow',
          label: `Action/${wfName}`,
          location: { file: file.path, startLine: 1, endLine: 1 },
          env: 'test',
        });
        for (const step of doc.runs.steps ?? []) {
          if (!step?.uses) continue;
          const actionNodeId = createActionNodeId(step.uses, file.path);
          nodes.push({
            id: actionNodeId,
            type: 'workflow',
            label: step.uses,
            location: { file: file.path, startLine: 1, endLine: 1 },
            env: 'test',
          });
          edges.push({
            from: wfNodeId,
            to: actionNodeId,
            kind: 'requires',
            confidence: 'static-exact',
            evidence: {
              file: file.path,
              line: 1,
              snippetRef: `uses: ${step.uses}`,
              description: `Composite action ${wfName} invokes step action ${step.uses}`,
            },
            fallback: 'none',
          });
        }
        continue;
      }

      if (!doc.jobs) continue;

      nodes.push({
        id: wfNodeId,
        type: 'workflow',
        label: wfName,
        location: { file: file.path, startLine: 1, endLine: 1 },
        env: 'test',
      });

      if (doc.on?.schedule && Array.isArray(doc.on.schedule)) {
        for (const s of doc.on.schedule) {
          if (s?.cron) {
            const cronNodeId = createCronNodeId(file.path, s.cron);
            nodes.push({
              id: cronNodeId,
              type: 'cron',
              label: s.cron,
              location: { file: file.path, startLine: 1, endLine: 1 },
              env: 'test',
            });
            edges.push({
              from: wfNodeId,
              to: cronNodeId,
              kind: 'requires',
              confidence: 'static-exact',
              evidence: {
                file: file.path,
                line: 1,
                snippetRef: `cron: ${s.cron}`,
                description: `Workflow ${wfName} is scheduled via cron "${s.cron}"`,
              },
              fallback: 'none',
            });
          }
        }
      }

      const jobNodeMap = new Map<string, string>();
      const sortedJobs = Object.entries(doc.jobs).sort(([a], [b]) => compareCodepoints(a, b));

      for (const [jobId, jobConfig] of sortedJobs) {
        if (!jobConfig || typeof jobConfig !== 'object') continue;
        const jobNodeId = createJobNodeId(file.path, `${wfName}:${jobId}`);
        jobNodeMap.set(jobId, jobNodeId);

        nodes.push({
          id: jobNodeId,
          type: 'job',
          label: jobConfig.name ?? jobId,
          location: { file: file.path, startLine: 1, endLine: 1 },
          env: 'test',
        });

        edges.push({
          from: wfNodeId,
          to: jobNodeId,
          kind: 'requires',
          confidence: 'static-exact',
          evidence: {
            file: file.path,
            line: 1,
            snippetRef: `job: ${jobId}`,
            description: `Workflow ${wfName} executes job ${jobId}`,
          },
          fallback: 'none',
        });

        // Dynamic expression in runs-on
        const rawRunner = jobConfig['runs-on'];
        const runnerList = Array.isArray(rawRunner) ? rawRunner : rawRunner ? [rawRunner] : [];
        for (const r of runnerList) {
          if (typeof r === 'string' && r.includes('${{')) {
            diagnostics.push({
              code: 'GHA_DYNAMIC_RUNNER_UNRESOLVED',
              message: `Job "${jobId}" uses dynamic runner expression "${r}" which cannot be resolved statically`,
              file: file.path,
              line: 1,
              severity: 'info',
            });
          }
        }

        // Reusable workflow job `uses:`
        if (jobConfig.uses) {
          const cleanUse = jobConfig.uses.replace(/^\.\//, '');
          const localWfId = workflowIdByPath.get(cleanUse);
          const targetId = localWfId ?? createActionNodeId(jobConfig.uses, file.path);
          if (!localWfId) {
            nodes.push({
              id: targetId,
              type: 'workflow',
              label: jobConfig.uses,
              location: { file: file.path, startLine: 1, endLine: 1 },
              env: 'test',
            });
          }
          edges.push({
            from: jobNodeId,
            to: targetId,
            kind: 'requires',
            confidence: 'static-exact',
            evidence: {
              file: file.path,
              line: 1,
              snippetRef: `uses: ${jobConfig.uses}`,
              description: `Job ${jobId} calls reusable workflow ${jobConfig.uses}`,
            },
            fallback: 'none',
          });
        }

        // Job container & service container images
        const containerImage =
          typeof jobConfig.container === 'string'
            ? jobConfig.container
            : jobConfig.container?.image;
        if (containerImage) {
          const imgId = createImageNodeId(containerImage, file.path);
          nodes.push({
            id: imgId,
            type: 'image',
            label: containerImage,
            location: { file: file.path, startLine: 1, endLine: 1 },
            env: 'test',
          });
          edges.push({
            from: jobNodeId,
            to: imgId,
            kind: 'requires',
            confidence: 'static-exact',
            evidence: {
              file: file.path,
              line: 1,
              snippetRef: `container: ${containerImage}`,
              description: `Job ${jobId} executes inside container image ${containerImage}`,
            },
            fallback: 'none',
          });
        }

        if (jobConfig.services && typeof jobConfig.services === 'object') {
          for (const [svcName, svcDef] of Object.entries(jobConfig.services).sort(([a], [b]) =>
            compareCodepoints(a, b),
          )) {
            if (!svcDef?.image) continue;
            const imgId = createImageNodeId(svcDef.image, file.path);
            nodes.push({
              id: imgId,
              type: 'image',
              label: svcDef.image,
              location: { file: file.path, startLine: 1, endLine: 1 },
              env: 'test',
            });
            edges.push({
              from: jobNodeId,
              to: imgId,
              kind: 'requires',
              confidence: 'static-exact',
              evidence: {
                file: file.path,
                line: 1,
                snippetRef: `services.${svcName}: ${svcDef.image}`,
                description: `Job ${jobId} runs service container ${svcDef.image}`,
              },
              fallback: 'none',
            });
          }
        }

        // Steps -> Action nodes (or local composite action)
        if (jobConfig.steps) {
          for (const step of jobConfig.steps) {
            if (step.uses) {
              const localClean = step.uses.replace(/^\.\//, '');
              const compositeId =
                workflowIdByPath.get(path.posix.join(localClean, 'action.yml')) ??
                workflowIdByPath.get(path.posix.join(localClean, 'action.yaml'));
              const actionNodeId = compositeId ?? createActionNodeId(step.uses, file.path);
              if (!compositeId) {
                nodes.push({
                  id: actionNodeId,
                  type: 'workflow',
                  label: step.uses,
                  location: { file: file.path, startLine: 1, endLine: 1 },
                  env: 'test',
                });
              }

              edges.push({
                from: jobNodeId,
                to: actionNodeId,
                kind: 'requires',
                confidence: 'static-exact',
                evidence: {
                  file: file.path,
                  line: 1,
                  snippetRef: `uses: ${step.uses}`,
                  description: `Job ${jobId} invokes action ${step.uses}`,
                },
                fallback: 'none',
              });
            }
          }
        }
      }

      // Job needs dependencies
      for (const [jobId, jobConfig] of sortedJobs) {
        const fromJobId = jobNodeMap.get(jobId);
        if (!fromJobId || !jobConfig?.needs) continue;

        const neededList = Array.isArray(jobConfig.needs) ? jobConfig.needs : [jobConfig.needs];
        for (const needed of neededList) {
          const toJobId = jobNodeMap.get(needed);
          if (toJobId) {
            edges.push({
              from: fromJobId,
              to: toJobId,
              kind: 'requires',
              confidence: 'static-exact',
              evidence: {
                file: file.path,
                line: 1,
                snippetRef: `needs: ${needed}`,
                description: `Job ${jobId} depends on completion of job ${needed}`,
              },
              fallback: 'none',
            });
          }
        }
      }
    }

    return { nodes, edges, diagnostics };
  }
}
