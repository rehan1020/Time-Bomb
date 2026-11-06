import fs from 'node:fs';
import { Report, Finding } from '@timebomb/schema';
import { runPipeline } from '../pipeline.js';

export interface DiffCommandOptions {
  base: string; // File path to base report.json or repo path
  head: string; // File path to head report.json or repo path
  format?: 'markdown' | 'json';
  now?: string;
}

export interface DiffResult {
  addedFindings: Finding[];
  resolvedFindings: Finding[];
  changedFindings: Array<{
    before: Finding;
    after: Finding;
    reachDelta: number;
    daysDelta: number | null;
  }>;
  totalHardReachDelta: number;
  totalDegradedReachDelta: number;
}

async function loadOrScanReport(pathOrReport: string, now?: string): Promise<Report> {
  if (fs.existsSync(pathOrReport) && fs.statSync(pathOrReport).isFile()) {
    const raw = fs.readFileSync(pathOrReport, 'utf-8');
    return JSON.parse(raw) as Report;
  }
  const result = await runPipeline({ repoPath: pathOrReport, now });
  return result.report;
}

function getHardReach(report: Report, findingId: string): number {
  return report.impacts?.find((i) => i.findingId === findingId)?.hardReach ?? 0;
}

export async function runDiff(options: DiffCommandOptions): Promise<{
  diff: DiffResult;
  formatted: string;
}> {
  const baseReport = await loadOrScanReport(options.base, options.now);
  const headReport = await loadOrScanReport(options.head, options.now);

  const baseMap = new Map<string, Finding>();
  for (const f of baseReport.findings) {
    baseMap.set(f.id, f);
  }

  const headMap = new Map<string, Finding>();
  for (const f of headReport.findings) {
    headMap.set(f.id, f);
  }

  const addedFindings: Finding[] = [];
  const resolvedFindings: Finding[] = [];
  const changedFindings: Array<{
    before: Finding;
    after: Finding;
    reachDelta: number;
    daysDelta: number | null;
  }> = [];

  for (const [id, headFinding] of headMap.entries()) {
    if (!baseMap.has(id)) {
      addedFindings.push(headFinding);
    } else {
      const baseFinding = baseMap.get(id)!;
      const headReach = getHardReach(headReport, id);
      const baseReach = getHardReach(baseReport, id);
      const reachDelta = headReach - baseReach;

      let daysDelta: number | null = null;
      if (headFinding.daysRemaining !== null && baseFinding.daysRemaining !== null) {
        daysDelta = headFinding.daysRemaining - baseFinding.daysRemaining;
      }

      if (
        headFinding.severity !== baseFinding.severity ||
        reachDelta !== 0 ||
        (daysDelta !== null && daysDelta !== 0)
      ) {
        changedFindings.push({
          before: baseFinding,
          after: headFinding,
          reachDelta,
          daysDelta,
        });
      }
    }
  }

  for (const [id, baseFinding] of baseMap.entries()) {
    if (!headMap.has(id)) {
      resolvedFindings.push(baseFinding);
    }
  }

  const baseHardReach = (baseReport.impacts ?? []).reduce((acc, i) => acc + i.hardReach, 0);
  const headHardReach = (headReport.impacts ?? []).reduce((acc, i) => acc + i.hardReach, 0);
  const baseDegradedReach = (baseReport.impacts ?? []).reduce((acc, i) => acc + i.degradedReach, 0);
  const headDegradedReach = (headReport.impacts ?? []).reduce((acc, i) => acc + i.degradedReach, 0);

  const diff: DiffResult = {
    addedFindings,
    resolvedFindings,
    changedFindings,
    totalHardReachDelta: headHardReach - baseHardReach,
    totalDegradedReachDelta: headDegradedReach - baseDegradedReach,
  };

  if (options.format === 'json') {
    return {
      diff,
      formatted: JSON.stringify(diff, null, 2),
    };
  }

  // Markdown format (optimized for GitHub PR comments)
  const lines: string[] = [];
  lines.push(`### 💣 Timebomb Temporal Impact Diff`);
  lines.push(``);
  lines.push(`| Metric | Base | Head | Delta |`);
  lines.push(`|---|---|---|---|`);
  lines.push(
    `| Total Findings | ${baseReport.findings.length} | ${headReport.findings.length} | ${
      headReport.findings.length - baseReport.findings.length > 0 ? '+' : ''
    }${headReport.findings.length - baseReport.findings.length} |`,
  );
  lines.push(
    `| Downstream Hard Reach | ${baseHardReach} | ${headHardReach} | ${
      diff.totalHardReachDelta > 0 ? '+' : ''
    }${diff.totalHardReachDelta} |`,
  );
  lines.push(
    `| Downstream Degraded Reach | ${baseDegradedReach} | ${headDegradedReach} | ${
      diff.totalDegradedReachDelta > 0 ? '+' : ''
    }${diff.totalDegradedReachDelta} |`,
  );
  lines.push(``);

  if (addedFindings.length > 0) {
    lines.push(`#### ⚠️ Introduced Latent Failures (+${addedFindings.length})`);
    lines.push(`| Detector | Severity | Detonates | Hard Reach | Location |`);
    lines.push(`|---|---|---|---|---|`);
    for (const f of addedFindings) {
      const reach = getHardReach(headReport, f.id);
      lines.push(
        `| \`${f.detectorId}\` | **${f.severity.toUpperCase()}** | ${
          f.detonatesAt ? f.detonatesAt.split('T')[0] : 'Indefinite'
        } | ${reach} | \`${f.evidence[0]?.file}:${f.evidence[0]?.startLine}\` |`,
      );
    }
    lines.push(``);
  }

  if (resolvedFindings.length > 0) {
    lines.push(`#### ✅ Resolved Latent Failures (-${resolvedFindings.length})`);
    lines.push(`| Detector | Severity | Location | Remediation |`);
    lines.push(`|---|---|---|---|`);
    for (const f of resolvedFindings) {
      lines.push(
        `| \`${f.detectorId}\` | ${f.severity} | \`${f.evidence[0]?.file}:${f.evidence[0]?.startLine}\` | ${f.remediation.suggestion} |`,
      );
    }
    lines.push(``);
  }

  if (changedFindings.length > 0) {
    lines.push(`#### 🔄 Changed Risk / Reach`);
    lines.push(`| Finding ID | Severity Shift | Reach Delta | Days Left Delta |`);
    lines.push(`|---|---|---|---|`);
    for (const ch of changedFindings) {
      lines.push(
        `| \`${ch.before.id.slice(0, 12)}...\` | ${ch.before.severity} -> ${ch.after.severity} | ${
          ch.reachDelta > 0 ? '+' : ''
        }${ch.reachDelta} | ${ch.daysDelta !== null ? `${ch.daysDelta}d` : 'N/A'} |`,
      );
    }
    lines.push(``);
  }

  if (addedFindings.length === 0 && resolvedFindings.length === 0 && changedFindings.length === 0) {
    lines.push(`No temporal failure changes detected.`);
  }

  return {
    diff,
    formatted: lines.join('\n'),
  };
}
