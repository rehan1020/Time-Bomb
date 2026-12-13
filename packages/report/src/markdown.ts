import {
  Report,
  Finding,
  compareCodepoints,
  formatDaysRemaining,
} from '@rehan-shashi/timebomb-schema';
import {
  redactReport,
  sanitizeForMarkdownProse,
  formatSafeMarkdownFence,
} from '@rehan-shashi/timebomb-redact';
import { ScoreBreakdown, computeFailureModeFactor } from '@rehan-shashi/timebomb-scoring';

export interface MarkdownReportOptions {
  breakdowns?: Map<string, ScoreBreakdown>;
  maxBytes?: number;
}

function escapeTableCell(value: string): string {
  return sanitizeForMarkdownProse(value, { escapePipes: true });
}

export function renderMarkdownReport(rawReport: Report, options?: MarkdownReportOptions): string {
  const report = redactReport(rawReport);
  const lines: string[] = [];

  lines.push('# Timebomb Scan Report');
  lines.push('');
  const repoDisplay =
    !report.repoRef || report.repoRef === 'repository'
      ? '(not specified; pass --repo-ref)'
      : `\`${sanitizeForMarkdownProse(report.repoRef)}\``;
  lines.push(`- **Target Repository**: ${repoDisplay}`);
  lines.push(`- **Scanned At**: \`${report.scannedAt}\``);
  lines.push(
    `- **Clock**: \`${report.clock.now}\` (${report.clock.isSimulated ? 'Simulated --now' : 'Real-time'})`,
  );
  lines.push(`- **Schema Version**: \`${report.schemaVersion}\``);
  if (report.technologyCoverage?.analyzed && report.technologyCoverage.analyzed.length > 0) {
    lines.push(
      `- **Analyzed Technologies**: ${report.technologyCoverage.analyzed.map((t) => `\`${escapeTableCell(t)}\``).join(', ')}`,
    );
  }
  if (
    report.technologyCoverage?.detectedUnanalyzed &&
    report.technologyCoverage.detectedUnanalyzed.length > 0
  ) {
    lines.push(
      `- **Detected Unanalyzed Technologies**: ${report.technologyCoverage.detectedUnanalyzed.map((t) => `\`${escapeTableCell(t)}\``).join(', ')}`,
    );
  }
  lines.push('');

  if (report.incomplete) {
    const reasons = report.incompleteReasons?.join(', ') || 'SCAN_BUDGET_REACHED';
    lines.push(
      `> **WARNING: INCOMPLETE SCAN** — Analysis terminated under deterministic bounds (${escapeTableCell(reasons)}). Results are partial and lower-bound.`,
    );
    lines.push('');
  }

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
    // 1. Overview Table
    lines.push(
      '| ID | Detector | Severity | Confidence | Detonates At | Days Remaining | Primary Location |',
    );
    lines.push('|---|---|---|---|---|---|---|');

    for (const f of report.findings) {
      const loc = f.evidence[0] ? `${f.evidence[0].file}:${f.evidence[0].startLine}` : 'unknown';
      const badge = formatDaysRemaining(f.daysRemaining, f.status);
      const days =
        f.daysRemaining !== null && (f.status === 'expired' || f.daysRemaining <= 0)
          ? `**${badge}**`
          : badge;
      const date = f.detonatesAt ? f.detonatesAt.split('T')[0] : 'None';
      lines.push(
        `| \`${escapeTableCell(f.id.slice(0, 12))}\` | \`${escapeTableCell(f.detectorId)}\` | **${escapeTableCell(f.severity.toUpperCase())}** | ${escapeTableCell(f.confidence)} | ${date} | ${days} | \`${escapeTableCell(loc)}\` |`,
      );
    }
    lines.push('');

    // Compute or retrieve score breakdowns for each finding
    const breakdowns = new Map<string, ScoreBreakdown>();
    for (const f of report.findings) {
      if (options?.breakdowns?.has(f.id)) {
        breakdowns.set(f.id, options.breakdowns.get(f.id)!);
      } else {
        const impact = report.impacts?.find((i) => i.findingId === f.id || i.nodeId === f.nodeId);
        const hard = impact?.hardReach ?? 0;
        const degraded = impact?.degradedReach ?? 0;
        const reachRaw = hard * 1.0 + degraded * 0.4;
        const reachFactor = Math.max(1.0, reachRaw);
        const hasEntryPoints = (impact?.entryPoints?.length ?? 0) > 0;
        const criticalityFactor = hasEntryPoints ? 1.0 : 0.8;
        const failureModeFactor = impact ? computeFailureModeFactor(impact) : 1.0;

        let urgencyFactor = 1.0;
        if (f.daysRemaining !== null) {
          if (f.daysRemaining <= 0) urgencyFactor = 2.0;
          else if (f.daysRemaining <= 30) urgencyFactor = 1.5;
          else if (f.daysRemaining <= 90) urgencyFactor = 1.2;
        }

        const finalScore =
          Math.round(reachFactor * criticalityFactor * failureModeFactor * 100) / 100;
        breakdowns.set(f.id, {
          reachFactor: Math.round(reachFactor * 100) / 100,
          criticalityFactor,
          failureModeFactor,
          urgencyFactor,
          finalScore,
        });
      }
    }

    // 2. Score Breakdown Table (reach, criticality, failure-mode, time)
    lines.push('### Score Breakdown (Reach, Criticality, Failure-Mode, Time)');
    lines.push('');
    lines.push(
      '| Finding ID | Detector | Reach Factor | Criticality | Failure-Mode | Time Urgency | Rank Score | Detonation Date | Days Remaining |',
    );
    lines.push('|---|---|---|---|---|---|---|---|---|');

    for (const f of report.findings) {
      const bd = breakdowns.get(f.id)!;
      const badge = formatDaysRemaining(f.daysRemaining, f.status);
      const days =
        f.daysRemaining !== null && (f.status === 'expired' || f.daysRemaining <= 0)
          ? `**${badge}**`
          : badge;
      const date = f.detonatesAt ? f.detonatesAt.split('T')[0] : 'None';
      lines.push(
        `| \`${escapeTableCell(f.id.slice(0, 12))}\` | \`${escapeTableCell(f.detectorId)}\` | ${bd.reachFactor.toFixed(2)} | ${bd.criticalityFactor.toFixed(2)} | ${bd.failureModeFactor.toFixed(2)} | ${bd.urgencyFactor.toFixed(2)}x | **${bd.finalScore.toFixed(2)}** | ${date} | ${days} |`,
      );
    }
    lines.push('');

    // 3. Two Orderings:
    // a. Ordered by Rank (Blast Radius × Criticality)
    const byRank: Finding[] = [...report.findings].sort((a, b) => {
      const scoreA = breakdowns.get(a.id)?.finalScore ?? 0;
      const scoreB = breakdowns.get(b.id)?.finalScore ?? 0;
      const diff = scoreB - scoreA;
      if (diff !== 0) return diff;
      const timeA = a.daysRemaining ?? Number.MAX_SAFE_INTEGER;
      const timeB = b.daysRemaining ?? Number.MAX_SAFE_INTEGER;
      const timeDiff = timeA - timeB;
      if (timeDiff !== 0) return timeDiff;
      return compareCodepoints(a.id, b.id);
    });

    lines.push('### Findings Ordered by Rank (Blast Radius × Criticality)');
    lines.push('');
    lines.push(
      '| Rank | Finding ID | Detector | Rank Score | Severity | Confidence | Primary Location |',
    );
    lines.push('|---|---|---|---|---|---|---|');

    byRank.forEach((f, idx) => {
      const bd = breakdowns.get(f.id)!;
      const loc = f.evidence[0] ? `${f.evidence[0].file}:${f.evidence[0].startLine}` : 'unknown';
      lines.push(
        `| #${idx + 1} | \`${escapeTableCell(f.id.slice(0, 12))}\` | \`${escapeTableCell(f.detectorId)}\` | **${bd.finalScore.toFixed(2)}** | **${escapeTableCell(f.severity.toUpperCase())}** | ${escapeTableCell(f.confidence)} | \`${escapeTableCell(loc)}\` |`,
      );
    });
    lines.push('');

    // b. Ordered by Time (Detonation Urgency)
    const byTime: Finding[] = [...report.findings].sort((a, b) => {
      const timeA = a.daysRemaining ?? Number.MAX_SAFE_INTEGER;
      const timeB = b.daysRemaining ?? Number.MAX_SAFE_INTEGER;
      const timeDiff = timeA - timeB;
      if (timeDiff !== 0) return timeDiff;
      const scoreA = breakdowns.get(a.id)?.finalScore ?? 0;
      const scoreB = breakdowns.get(b.id)?.finalScore ?? 0;
      const scoreDiff = scoreB - scoreA;
      if (scoreDiff !== 0) return scoreDiff;
      return compareCodepoints(a.id, b.id);
    });

    lines.push('### Findings Ordered by Time (Detonation Urgency)');
    lines.push('');
    lines.push(
      '| Urgency Rank | Finding ID | Detector | Detonates At | Days Remaining | Rank Score | Primary Location |',
    );
    lines.push('|---|---|---|---|---|---|---|');

    byTime.forEach((f, idx) => {
      const bd = breakdowns.get(f.id)!;
      const loc = f.evidence[0] ? `${f.evidence[0].file}:${f.evidence[0].startLine}` : 'unknown';
      const badge = formatDaysRemaining(f.daysRemaining, f.status);
      const days = badge === 'Indefinite' ? 'Indefinite' : `**${badge}**`;
      const date = f.detonatesAt ? f.detonatesAt.split('T')[0] : 'None';
      lines.push(
        `| #${idx + 1} | \`${escapeTableCell(f.id.slice(0, 12))}\` | \`${escapeTableCell(f.detectorId)}\` | ${date} | ${days} | ${bd.finalScore.toFixed(2)} | \`${escapeTableCell(loc)}\` |`,
      );
    });
    lines.push('');

    lines.push('### Finding Details & Remediation');
    lines.push('');

    for (const f of report.findings) {
      lines.push(`#### [${f.severity.toUpperCase()}] ${f.detectorId} (\`${f.id}\`)`);
      lines.push(`- **Node**: \`${f.nodeId}\``);
      lines.push(`- **Detonation Date**: ${f.detonatesAt ?? 'Indefinite'}`);
      lines.push(`- **Remediation**: ${sanitizeForMarkdownProse(f.remediation.suggestion)}`);
      if (f.remediation.docsUrl) {
        lines.push(`- **Documentation**: [Link](${f.remediation.docsUrl})`);
      }
      lines.push('- **Evidence**:');
      for (const ev of f.evidence) {
        const safeFile = sanitizeForMarkdownProse(ev.file);
        const safeMsg = ev.message ? sanitizeForMarkdownProse(ev.message) : '';
        lines.push(
          `  - \`${safeFile}:${ev.startLine}-${ev.endLine}\`${safeMsg ? `: ${safeMsg}` : ''}`,
        );
        if (ev.snippet) {
          const neutralizedSnippet = sanitizeForMarkdownProse(ev.snippet);
          for (const fenceLine of formatSafeMarkdownFence(neutralizedSnippet, '    ')) {
            lines.push(fenceLine);
          }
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
        `| #${i + 1} | \`${escapeTableCell(cp.label)}\` | **${cp.reach} downstream nodes** | ${cp.score.toFixed(2)} | \`${escapeTableCell(cp.nodeId.slice(0, 12))}\` |`,
      );
    }
    lines.push('');
  }

  // Long-Horizon Findings Beyond Scan Horizon
  if (report.beyondHorizonFindings && report.beyondHorizonFindings.length > 0) {
    lines.push(`## Findings Beyond Scan Horizon (> ${report.horizonDays ?? 730}d)`);
    lines.push('');
    lines.push('| ID | Detector | Severity | Detonates At | Days Remaining | Primary Location |');
    lines.push('|---|---|---|---|---|---|');
    for (const f of report.beyondHorizonFindings) {
      const loc = f.evidence[0] ? `${f.evidence[0].file}:${f.evidence[0].startLine}` : 'unknown';
      const date = f.detonatesAt ? f.detonatesAt.split('T')[0] : 'None';
      const badge = formatDaysRemaining(f.daysRemaining, f.status);
      lines.push(
        `| \`${escapeTableCell(f.id.slice(0, 12))}\` | \`${escapeTableCell(f.detectorId)}\` | **${escapeTableCell(f.severity.toUpperCase())}** | ${date} | ${badge} | \`${escapeTableCell(loc)}\` |`,
      );
    }
    lines.push('');
  }

  // Suppressed Findings (Auditable Record; Excluded from Active Counts and Gates)
  if (report.suppressedFindings && report.suppressedFindings.length > 0) {
    lines.push(`## Suppressed Findings (${report.suppressedFindings.length})`);
    lines.push('');
    lines.push('| ID | Detector | Kind | Owner | Until | Reason | Location |');
    lines.push('|---|---|---|---|---|---|---|');
    for (const f of report.suppressedFindings) {
      const sup = f.suppression;
      const loc = f.evidence[0] ? `${f.evidence[0].file}:${f.evidence[0].startLine}` : 'unknown';
      lines.push(
        `| \`${escapeTableCell(f.id.slice(0, 12))}\` | \`${escapeTableCell(f.detectorId)}\` | ${escapeTableCell(sup?.kind ?? 'waiver')} | ${escapeTableCell(sup?.owner ?? '-')} | ${escapeTableCell(sup?.until ?? '-')} | ${escapeTableCell(sup?.reason ?? '-')} | \`${escapeTableCell(loc)}\` |`,
      );
    }
    lines.push('');
  }

  // Diagnostics Section
  if (report.diagnostics && report.diagnostics.length > 0) {
    lines.push('## Diagnostics');
    lines.push('');
    lines.push('| Severity | Code | Location | Message |');
    lines.push('|---|---|---|---|');
    for (const d of report.diagnostics) {
      const loc = d.file ? (d.line ? `${d.file}:${d.line}` : d.file) : 'global';
      const sev = (d.severity ?? 'warning').toUpperCase();
      lines.push(
        `| **${sev}** | \`${escapeTableCell(d.code)}\` | \`${escapeTableCell(loc)}\` | ${escapeTableCell(d.message)} |`,
      );
    }
    lines.push('');
  }

  const rawMarkdown = lines.join('\n');
  const maxBytes = options?.maxBytes ?? 1_048_576;
  if (Buffer.byteLength(rawMarkdown, 'utf-8') <= maxBytes) {
    return rawMarkdown;
  }
  const notice = '\n\n> *[Report truncated deterministically due to maxBytes output budget.]*';
  const budget = Math.max(0, maxBytes - Buffer.byteLength(notice, 'utf-8'));
  return Buffer.from(rawMarkdown, 'utf-8').subarray(0, budget).toString('utf-8') + notice;
}
