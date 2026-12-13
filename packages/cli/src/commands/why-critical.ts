import { runPipeline } from '../pipeline.js';
import { sanitizeForTerminal } from '@rehan-shashi/timebomb-redact';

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

  // Forward traverse outgoing dependencies from the entry point
  const dependencyNodeIds = new Set<string>();
  const queue = [entryNode.id];
  const visited = new Set<string>([entryNode.id]);

  while (queue.length > 0) {
    const current = queue.shift()!;
    const outgoing = result.graphStore.getOutgoingEdges(current);
    for (const edge of outgoing) {
      if (edge.kind === 'observes') continue;
      dependencyNodeIds.add(edge.to);
      if (!visited.has(edge.to)) {
        visited.add(edge.to);
        queue.push(edge.to);
      }
    }
  }

  // Find findings affecting any of these downstream dependencies or impacting this entrypoint
  const criticalSources = result.report.findings.filter((f) => {
    if (dependencyNodeIds.has(f.nodeId) || f.nodeId === entryNode.id) return true;
    const impact = result.report.impacts?.find((i) => i.findingId === f.id);
    return impact?.entryPoints.includes(entryNode.id) ?? false;
  });

  const lines: string[] = [];
  lines.push(`🎯 Criticality Analysis for Entrypoint: ${sanitizeForTerminal(entryNode.label)}`);
  lines.push(`--------------------------------------------------`);
  lines.push(`• Node ID:    ${entryNode.id}`);
  lines.push(`• Type:       ${entryNode.type}`);
  lines.push(`• Location:   ${sanitizeForTerminal(entryNode.location.file)}`);
  lines.push(`• Dependency Nodes: ${dependencyNodeIds.size}`);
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
    lines.push(`     Target:   ${sanitizeForTerminal(upstreamNode?.label ?? f.nodeId)}`);
    lines.push(
      `     File:     ${sanitizeForTerminal(f.evidence[0]?.file ?? 'unknown')}:${f.evidence[0]?.startLine ?? 1}`,
    );
    lines.push(
      `     Detonation: ${f.detonatesAt ? `${f.detonatesAt} (${f.daysRemaining} days left)` : 'Indefinite'}`,
    );
    lines.push(`     Fix:      ${sanitizeForTerminal(f.remediation.suggestion)}`);
  });

  return lines.join('\n');
}
