import { runPipeline } from '../pipeline.js';
import { sanitizeForTerminal } from '@rehan-shashi/timebomb-redact';

export interface ChokepointsCommandOptions {
  repoPath: string;
  top?: number;
  now?: string;
  configPath?: string;
}

export async function runChokepoints(options: ChokepointsCommandOptions): Promise<string> {
  const result = await runPipeline({
    repoPath: options.repoPath,
    now: options.now,
    configPath: options.configPath,
  });

  const topN = options.top ?? 10;
  const chokepoints = result.report.chokepoints.slice(0, topN);

  const lines: string[] = [];
  lines.push(`🏛️ Single Points of Failure (Chokepoints Ranking - Top ${topN})`);
  lines.push(`--------------------------------------------------`);

  if (chokepoints.length === 0) {
    lines.push(`No critical chokepoints identified in this repository.`);
    return lines.join('\n');
  }

  chokepoints.forEach((cp, idx) => {
    const node = result.graphStore.getNode(cp.nodeId);
    lines.push(
      `  ${idx + 1}. [Reach: ${cp.reach}] ${sanitizeForTerminal(cp.label)} (${node?.type ?? 'node'})`,
    );
    lines.push(`     Node ID:      ${cp.nodeId}`);
    lines.push(`     Score:        ${cp.score}`);
    if (node?.location.file) {
      lines.push(
        `     Location:     ${sanitizeForTerminal(node.location.file)}:${node.location.startLine}-${node.location.endLine}`,
      );
    }
  });

  return lines.join('\n');
}
