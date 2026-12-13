import { runPipeline } from '../pipeline.js';
import { calculateImpact, reverseTraverse } from '@rehan-shashi/timebomb-graph';
import { sanitizeForTerminal } from '@rehan-shashi/timebomb-redact';
import { compareCodepoints } from '@rehan-shashi/timebomb-schema';
import { parseStrictIsoInstant } from '@rehan-shashi/timebomb-core';

export interface WhatIfCommandOptions {
  repoPath: string;
  target?: string;
  date?: string;
  now?: string;
  configPath?: string;
}

export async function runWhatIf(options: WhatIfCommandOptions): Promise<string> {
  const result = await runPipeline({
    repoPath: options.repoPath,
    now: options.now,
    configPath: options.configPath,
  });

  const lines: string[] = [];

  if (options.date) {
    const parsedTarget = parseStrictIsoInstant(options.date);
    const targetMs = parsedTarget.ok ? parsedTarget.utcMs : Date.parse(options.date);
    const detonatingFindings = result.report.findings.filter((f) => {
      if (!f.detonatesAt) return false;
      const dtMs = Date.parse(f.detonatesAt);
      return Number.isFinite(dtMs) && dtMs <= targetMs;
    });

    lines.push(`⚡ What-If Simulation: All Failures by Date ${options.date}`);
    lines.push(`--------------------------------------------------`);
    lines.push(`• Detonating Findings: ${detonatingFindings.length}`);

    if (detonatingFindings.length === 0) {
      lines.push(`No latent timebombs detonate on or before ${options.date}.`);
      return lines.join('\n');
    }

    const unionHardNodes = new Set<string>();
    const unionDegradedNodes = new Set<string>();
    const unionEntryPoints = new Map<string, string>();

    for (const f of detonatingFindings) {
      const rev = reverseTraverse(f.nodeId, result.graphStore);
      for (const hid of rev.hardNodes) {
        unionHardNodes.add(hid);
        unionDegradedNodes.delete(hid);
      }
      for (const did of rev.degradedNodes) {
        if (!unionHardNodes.has(did)) {
          unionDegradedNodes.add(did);
        }
      }
      const impact = calculateImpact(f.nodeId, result.graphStore);
      for (const epId of impact.entryPoints) {
        const epNode = result.graphStore.getNode(epId);
        unionEntryPoints.set(
          epId,
          `[${epNode?.type ?? 'entrypoint'}] ${sanitizeForTerminal(epNode?.label ?? epId)}`,
        );
      }
    }

    lines.push(`• Union Hard Reach:     ${unionHardNodes.size} node(s) completely fail`);
    lines.push(`• Union Degraded Reach: ${unionDegradedNodes.size} node(s) degraded`);
    lines.push(`• Impacted Entrypoints: ${unionEntryPoints.size}`);

    if (unionEntryPoints.size > 0) {
      lines.push(`\n🚨 Entrypoints Affected:`);
      for (const [id, label] of [...unionEntryPoints.entries()].sort(([a], [b]) =>
        compareCodepoints(a, b),
      )) {
        lines.push(`  - ${label} (${id})`);
      }
    }

    lines.push(`\n💣 Detonating Items:`);
    for (const f of detonatingFindings) {
      lines.push(`  - [${f.severity.toUpperCase()}] ${f.detectorId} (${f.detonatesAt}): ${f.id}`);
    }

    return lines.join('\n');
  }

  if (!options.target) {
    throw new Error('Either a target node ID/label or a --date flag must be specified.');
  }

  // Find target node
  const allNodes = result.graphStore.getAllNodes();
  const targetNode =
    result.graphStore.getNode(options.target) ||
    allNodes.find(
      (n) =>
        n.id.startsWith(options.target!) ||
        n.label.toLowerCase().includes(options.target!.toLowerCase()),
    );

  if (!targetNode) {
    throw new Error(`Node matching '${options.target}' was not found in the repository graph.`);
  }

  const impact = calculateImpact(targetNode.id, result.graphStore);

  lines.push(`⚡ What-If Simulation: Simulated Failure of Node`);
  lines.push(`--------------------------------------------------`);
  lines.push(`• Node ID:  ${targetNode.id}`);
  lines.push(`• Type:     ${targetNode.type}`);
  lines.push(`• Label:    ${sanitizeForTerminal(targetNode.label)}`);
  lines.push(
    `• Location: ${sanitizeForTerminal(targetNode.location.file)}:${targetNode.location.startLine}-${targetNode.location.endLine}`,
  );
  lines.push(`\n💥 Cascading Blast Radius:`);
  lines.push(`• Hard Reach (requires):    ${impact.hardReach} node(s)`);
  lines.push(`• Degraded Reach (optional): ${impact.degradedReach} node(s)`);
  lines.push(`• Entrypoints Compromised:   ${impact.entryPoints.length}`);

  if (impact.entryPoints.length > 0) {
    lines.push(`\n🚨 Impacted Entrypoints:`);
    for (const epId of impact.entryPoints) {
      const epNode = result.graphStore.getNode(epId);
      lines.push(
        `  - [${epNode?.type ?? 'entrypoint'}] ${sanitizeForTerminal(epNode?.label ?? epId)} (${sanitizeForTerminal(epNode?.location.file ?? 'unknown')})`,
      );
    }
  }

  return lines.join('\n');
}
