import { runPipeline } from '../pipeline.js';
import { calculateImpact } from '@rehan-shashi/timebomb-graph';
import { ImpactPath, ImpactPathEdge } from '@rehan-shashi/timebomb-schema';
import { sanitizeForTerminal } from '@rehan-shashi/timebomb-redact';

export interface ExplainCommandOptions {
  repoPath: string;
  findingId: string;
  now?: string;
  configPath?: string;
}

export async function runExplain(options: ExplainCommandOptions): Promise<string> {
  const result = await runPipeline({
    repoPath: options.repoPath,
    now: options.now,
    configPath: options.configPath,
  });

  const finding = result.report.findings.find(
    (f) => f.id === options.findingId || f.id.startsWith(options.findingId),
  );

  if (!finding) {
    throw new Error(`Finding with ID matching '${options.findingId}' was not found.`);
  }

  const node = result.graphStore.getNode(finding.nodeId);
  const impact =
    result.report.impacts?.find((i) => i.findingId === finding.id) ??
    calculateImpact(finding.nodeId, result.graphStore);
  const score = result.findingScores.get(finding.id);
  const bd = result.findingBreakdowns?.get(finding.id);

  const lines: string[] = [];
  lines.push(`🔍 Finding Explanation: ${finding.id}`);
  lines.push(`--------------------------------------------------`);
  lines.push(`• Detector:      ${finding.detectorId}`);
  lines.push(`• Severity:      ${finding.severity.toUpperCase()}`);
  lines.push(`• Confidence:    ${finding.confidence}`);
  lines.push(`• Detonates At:  ${finding.detonatesAt ?? 'Indefinite'}`);
  lines.push(
    `• Days Left:     ${finding.daysRemaining !== null ? `${finding.daysRemaining} days` : 'N/A'}`,
  );
  if (score !== undefined) {
    lines.push(`• Risk Score:    ${score.toFixed(2)}`);
  }
  if (bd) {
    lines.push(`  - Reach Factor:        ${bd.reachFactor.toFixed(2)}`);
    lines.push(`  - Criticality Factor:  ${bd.criticalityFactor.toFixed(2)}`);
    lines.push(`  - Failure-Mode Factor: ${bd.failureModeFactor.toFixed(2)}`);
    lines.push(`  - Urgency Multiplier:  ${bd.urgencyFactor.toFixed(2)}x`);
  }

  lines.push(`\n📍 Detonation Target:`);
  lines.push(`• Node ID:  ${node?.id ?? finding.nodeId}`);
  lines.push(`• Type:     ${node?.type ?? 'unknown'}`);
  lines.push(`• Label:    ${sanitizeForTerminal(node?.label ?? 'N/A')}`);
  if (node?.location.file) {
    lines.push(
      `• Location: ${sanitizeForTerminal(node.location.file)}:${node.location.startLine}-${node.location.endLine}`,
    );
  }

  lines.push(`\n💥 Blast Radius (Lower Bound):`);
  lines.push(`• Hard Reach (Total Failure):     ${impact.hardReach} downstream node(s)`);
  lines.push(`• Degraded Reach (Soft Failure):  ${impact.degradedReach} node(s)`);
  lines.push(`• Impacted Entrypoints:           ${impact.entryPoints.length}`);

  if (impact.entryPoints.length > 0) {
    lines.push(`\n🚨 Compromised Entrypoints:`);
    for (const epId of impact.entryPoints) {
      const epNode = result.graphStore.getNode(epId);
      lines.push(
        `  - [${epNode?.type ?? 'entrypoint'}] ${sanitizeForTerminal(epNode?.label ?? epId)} (${sanitizeForTerminal(epNode?.location.file ?? 'unknown')})`,
      );
    }
  }

  if (impact.paths && impact.paths.length > 0) {
    lines.push(`\n🛤️ Propagation Paths (Top ${impact.paths.length}):`);
    impact.paths.forEach((p: ImpactPath, idx: number) => {
      lines.push(`  Path ${idx + 1}:`);
      p.edges.forEach((edge: ImpactPathEdge, hop: number) => {
        lines.push(
          `    (${hop + 1}) [${edge.kind}] -> ${edge.to} (at ${sanitizeForTerminal(edge.evidence.file)}:${edge.evidence.line})`,
        );
      });
    });
  }

  lines.push(`\n🛠️ Remediation:`);
  lines.push(`• Suggestion: ${sanitizeForTerminal(finding.remediation.suggestion)}`);
  if (finding.remediation.docsUrl) {
    lines.push(`• Reference:  ${finding.remediation.docsUrl}`);
  }

  return lines.join('\n');
}
