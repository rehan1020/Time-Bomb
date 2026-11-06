import { runPipeline } from '../pipeline.js';
import { reverseTraverse } from '@timebomb/graph';

export interface WhyCriticalCommandOptions {
  repoPath: string;
  entryPoint: string;
  now?: string;
  configPath?: string;
}

export async function runWhyCritical(options: WhyCriticalCommandOptions): Promise<string> {
  const result = await runPipeline({
    repoPath: options.repoPath,
    now: options.now,
    configPath: options.configPath,
  });

  const allNodes = result.graphStore.getAllNodes();
  const entryNode =
    result.graphStore.getNode(options.entryPoint) ||
    allNodes.find(
      (n) =>
        n.id.startsWith(options.entryPoint) ||
        n.label.toLowerCase().includes(options.entryPoint.toLowerCase()),
    );

  if (!entryNode) {
    throw new Error(`Entrypoint matching '${options.entryPoint}' was not found in the graph.`);
  }

  // Reverse traverse to find upstream dependencies
  const upstream = reverseTraverse(entryNode.id, result.graphStore);
  const upstreamNodeIds = new Set([...upstream.hardNodes, ...upstream.degradedNodes]);

  // Find findings affecting any of these upstream nodes
  const criticalSources = result.report.findings.filter(
    (f) => upstreamNodeIds.has(f.nodeId) || f.nodeId === entryNode.id,
  );

  const lines: string[] = [];
  lines.push(`🎯 Criticality Analysis for Entrypoint: ${entryNode.label}`);
  lines.push(`--------------------------------------------------`);
  lines.push(`• Node ID:    ${entryNode.id}`);
  lines.push(`• Type:       ${entryNode.type}`);
  lines.push(`• Location:   ${entryNode.location.file}`);
  lines.push(`• Upstream Dependency Nodes: ${upstreamNodeIds.size}`);
  lines.push(`• Latent Temporal Vulnerabilities: ${criticalSources.length}`);

  if (criticalSources.length === 0) {
    lines.push(`\n✅ No latent timebombs detected on upstream dependencies for this entrypoint.`);
    return lines.join('\n');
  }

  lines.push(`\n⚠️ Ranked Upstream Failure Sources:`);
  criticalSources.forEach((f, idx) => {
    const upstreamNode = result.graphStore.getNode(f.nodeId);
    const score = result.findingScores.get(f.id);
    lines.push(
      `  ${idx + 1}. [${f.severity.toUpperCase()}] ${f.detectorId} (Score: ${score ?? 'N/A'})`,
    );
    lines.push(`     Target:   ${upstreamNode?.label ?? f.nodeId}`);
    lines.push(`     File:     ${f.evidence[0]?.file}:${f.evidence[0]?.startLine}`);
    lines.push(
      `     Detonation: ${f.detonatesAt ? `${f.detonatesAt} (${f.daysRemaining} days left)` : 'Indefinite'}`,
    );
    lines.push(`     Fix:      ${f.remediation.suggestion}`);
  });

  return lines.join('\n');
}
