import {
  Node,
  Edge,
  compareCodepoints,
  createWorkflowNodeId,
  createJobNodeId,
  createActionNodeId,
  createCronNodeId,
} from '@timebomb/schema';
import { parse as parseYaml } from 'yaml';
import { Extractor, ExtractorContext, ExtractionResult } from './types.js';

interface WorkflowJob {
  name?: string;
  needs?: string[] | string;
  steps?: Array<{ uses?: string; name?: string }>;
}

interface WorkflowDoc {
  name?: string;
  on?: {
    schedule?: Array<{ cron?: string }>;
    [key: string]: unknown;
  };
  jobs?: Record<string, WorkflowJob>;
}

export class CiExtractor implements Extractor {
  public readonly name = 'ci';

  public extract(context: ExtractorContext): ExtractionResult {
    const nodes: Node[] = [];
    const edges: Edge[] = [];

    for (const file of context.files) {
      if (!file.path.includes('.github/workflows')) continue;

      try {
        const doc = parseYaml(file.content) as WorkflowDoc;
        if (!doc?.jobs) continue;

        const wfName =
          doc.name ??
          file.path
            .split('/')
            .pop()
            ?.replace(/\.ya?ml$/, '') ??
          'workflow';
        const wfNodeId = createWorkflowNodeId(file.path, wfName);

        nodes.push({
          id: wfNodeId,
          type: 'workflow',
          label: wfName,
          location: { file: file.path, startLine: 1, endLine: 1 },
          env: 'test',
        });

        // Cron schedules in workflow triggers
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
          const jobNodeId = createJobNodeId(file.path, `${wfName}:${jobId}`);
          jobNodeMap.set(jobId, jobNodeId);

          nodes.push({
            id: jobNodeId,
            type: 'job',
            label: jobConfig.name ?? jobId,
            location: { file: file.path, startLine: 1, endLine: 1 },
            env: 'test',
          });

          // Workflow -> Job edge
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

          // Steps -> Action nodes
          if (jobConfig.steps) {
            for (const step of jobConfig.steps) {
              if (step.uses) {
                const actionNodeId = createActionNodeId(step.uses, file.path);
                nodes.push({
                  id: actionNodeId,
                  type: 'workflow',
                  label: step.uses,
                  location: { file: file.path, startLine: 1, endLine: 1 },
                  env: 'test',
                });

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
          if (!fromJobId || !jobConfig.needs) continue;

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
      } catch {
        // Skip malformed workflows
      }
    }

    return { nodes, edges };
  }
}
