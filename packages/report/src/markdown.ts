import { Report } from '@timebomb/schema';

export function renderMarkdownReport(report: Report): string {
  const lines: string[] = [];

  lines.push('# Timebomb Scan Report');
  lines.push('');
  lines.push(`- **Target Repository**: \`${report.repoRef}\``);
  lines.push(`- **Scanned At**: \`${report.scannedAt}\``);
  lines.push(
    `- **Clock**: \`${report.clock.now}\` (${report.clock.isSimulated ? 'Simulated --now' : 'Real-time'})`,
  );
  lines.push(`- **Schema Version**: \`${report.schemaVersion}\``);
  lines.push('');

  // Summary Metrics
  lines.push('## Graph & Execution Summary');
  lines.push('');
  lines.push(`| Metric | Value |`);
  lines.push(`|---|---|`);
  lines.push(`| Total Nodes Analyzed | ${report.graphStats.nodeCount} |`);
  lines.push(`| Total Dependency Edges | ${report.graphStats.edgeCount} |`);
  lines.push(`| Latent Findings Detected | ${report.findings.length} |`);
  lines.push(`| Critical Chokepoints (SPOF) | ${report.chokepoints.length} |`);
  lines.push('');

  // Findings Table
  lines.push('## Latent Temporal Findings');
  lines.push('');

  if (report.findings.length === 0) {
    lines.push('No latent temporal hazards detected. Clean scan.');
  } else {
    lines.push(
      '| ID | Detector | Severity | Confidence | Detonates At | Days Remaining | Primary Location |',
    );
    lines.push('|---|---|---|---|---|---|---|');

    for (const f of report.findings) {
      const loc = f.evidence[0] ? `${f.evidence[0].file}:${f.evidence[0].startLine}` : 'unknown';
      const days =
        f.daysRemaining !== null
          ? f.daysRemaining <= 0
            ? `**EXPIRED (${f.daysRemaining}d)**`
            : `${f.daysRemaining}d`
          : 'Indefinite';
      const date = f.detonatesAt ? f.detonatesAt.split('T')[0] : 'None';
      lines.push(
        `| \`${f.id.slice(0, 12)}\` | \`${f.detectorId}\` | **${f.severity.toUpperCase()}** | ${f.confidence} | ${date} | ${days} | \`${loc}\` |`,
      );
    }

    lines.push('');
    lines.push('### Finding Details & Remediation');
    lines.push('');

    for (const f of report.findings) {
      lines.push(`#### [${f.severity.toUpperCase()}] ${f.detectorId} (\`${f.id}\`)`);
      lines.push(`- **Node**: \`${f.nodeId}\``);
      lines.push(`- **Detonation Date**: ${f.detonatesAt ?? 'Indefinite'}`);
      lines.push(`- **Remediation**: ${f.remediation.suggestion}`);
      if (f.remediation.docsUrl) {
        lines.push(`- **Documentation**: [Link](${f.remediation.docsUrl})`);
      }
      lines.push('- **Evidence**:');
      for (const ev of f.evidence) {
        lines.push(
          `  - \`${ev.file}:${ev.startLine}-${ev.endLine}\`${ev.message ? `: ${ev.message}` : ''}`,
        );
        if (ev.snippet) {
          lines.push('    ```');
          lines.push(`    ${ev.snippet}`);
          lines.push('    ```');
        }
      }
      lines.push('');
    }
  }

  // Chokepoints Table
  if (report.chokepoints.length > 0) {
    lines.push('## Single Points of Failure (Chokepoints)');
    lines.push('');
    lines.push('| Rank | Node Label | Reach (Blast Radius) | SPOF Score | Node ID |');
    lines.push('|---|---|---|---|---|');

    for (let i = 0; i < report.chokepoints.length; i++) {
      const cp = report.chokepoints[i]!;
      lines.push(
        `| #${i + 1} | \`${cp.label}\` | **${cp.reach} downstream nodes** | ${cp.score.toFixed(2)} | \`${cp.nodeId.slice(0, 12)}\` |`,
      );
    }
    lines.push('');
  }

  return lines.join('\n');
}
