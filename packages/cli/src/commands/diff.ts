import fs from 'node:fs';
import { Report, Finding, compareCodepoints, stableStringify } from '@rehan-shashi/timebomb-schema';
import { redactReport, sanitizeForMarkdownProse } from '@rehan-shashi/timebomb-redact';
import { GraphStore, reverseTraverse } from '@rehan-shashi/timebomb-graph';
import { runPipeline } from '../pipeline.js';

export interface DiffCommandOptions {
  base: string; // File path to base report.json or repo path
  head: string; // File path to head report.json or repo path
  format?: 'markdown' | 'json';
  now?: string;
}

export interface DiffEdgeEvidence {
  file: string;
  line: number;
  snippetRef?: string;
  description?: string;
}

export interface DiffNewEdge {
  from: string;
  to: string;
  kind: string;
  evidence: DiffEdgeEvidence;
}

export interface DiffChangedFinding {
  before: Finding;
  after: Finding;
  reachDelta: number;
  hardReachDelta: number;
  degradedReachDelta: number;
  daysDelta: number | null;
  newEdges: DiffNewEdge[];
}

export interface DiffRenamedFinding {
  before: Finding;
  after: Finding;
  oldPath: string;
  newPath: string;
  matchReason: string;
}

export interface DiffResult {
  addedFindings: Finding[];
  resolvedFindings: Finding[];
  changedFindings: DiffChangedFinding[];
  renamedFindings?: DiffRenamedFinding[];
  totalHardReachDelta: number;
  totalDegradedReachDelta: number;
}

interface LoadedData {
  report: Report;
  graphStore?: GraphStore;
}

async function loadOrScanData(pathOrReport: string, now?: string): Promise<LoadedData> {
  if (fs.existsSync(pathOrReport) && fs.statSync(pathOrReport).isFile()) {
    const raw = fs.readFileSync(pathOrReport, 'utf-8');
    return { report: JSON.parse(raw) as Report };
  }
  const result = await runPipeline({ repoPath: pathOrReport, now });
  return { report: result.report, graphStore: result.graphStore };
}

function getHardReach(report: Report, findingId: string): number {
  return report.impacts?.find((i) => i.findingId === findingId)?.hardReach ?? 0;
}

function getDegradedReach(report: Report, findingId: string): number {
  return report.impacts?.find((i) => i.findingId === findingId)?.degradedReach ?? 0;
}

function escapeTableCell(value: string): string {
  return sanitizeForMarkdownProse(value, { escapePipes: true });
}

function extractCertFingerprint(f: Finding): string | undefined {
  for (const ev of f.evidence) {
    const m = /SHA256:\s*([0-9A-Fa-f:]{16,})/.exec(ev.snippet ?? '');
    if (m && m[1]) return m[1].toUpperCase();
    const sm = /\(serial\s+([0-9A-Fa-f]+)\)/.exec(ev.message ?? '');
    if (sm && sm[1]) return `SERIAL:${sm[1].toUpperCase()}:${f.detonatesAt ?? ''}`;
  }
  return undefined;
}

function pathSimilarityScore(a: string, b: string): number {
  const baseA = a.split('/').pop() ?? a;
  const baseB = b.split('/').pop() ?? b;
  if (baseA === baseB) return 0.7;
  const segsA = new Set(a.split('/'));
  const segsB = new Set(b.split('/'));
  let overlap = 0;
  for (const s of segsA) if (segsB.has(s)) overlap++;
  const union = new Set([...segsA, ...segsB]).size;
  return union === 0 ? 0 : overlap / union;
}

function findRenameMatchReason(a: Finding, b: Finding): string | undefined {
  if (a.detectorId !== b.detectorId) return undefined;
  const fpA = extractCertFingerprint(a);
  const fpB = extractCertFingerprint(b);
  if (fpA && fpB && fpA === fpB) {
    return 'identical certificate fingerprint across moved path';
  }
  const fileA = a.evidence[0]?.file ?? '';
  const fileB = b.evidence[0]?.file ?? '';
  if (!fileA || !fileB || fileA === fileB) return undefined;
  const sim = pathSimilarityScore(fileA, fileB);
  if (
    sim >= 0.4 &&
    a.detonatesAt === b.detonatesAt &&
    (a.evidence[0]?.snippet ?? '') === (b.evidence[0]?.snippet ?? '')
  ) {
    return 'matching signature and similar filename/path across rename';
  }
  return undefined;
}

export async function runDiff(options: DiffCommandOptions): Promise<{
  diff: DiffResult;
  formatted: string;
}> {
  const baseData = await loadOrScanData(options.base, options.now);
  const headData = await loadOrScanData(options.head, options.now);

  const baseReport = redactReport(baseData.report);
  const headReport = redactReport(headData.report);

  const baseMap = new Map<string, Finding>();
  for (const f of baseReport.findings) {
    baseMap.set(f.id, f);
  }

  const headMap = new Map<string, Finding>();
  for (const f of headReport.findings) {
    headMap.set(f.id, f);
  }

  const rawAdded: Finding[] = [];
  const rawResolved: Finding[] = [];
  const changedFindings: DiffChangedFinding[] = [];
  const renamedFindings: DiffRenamedFinding[] = [];

  const headIdsSorted = [...headMap.keys()].sort(compareCodepoints);
  for (const id of headIdsSorted) {
    const headFinding = headMap.get(id)!;
    if (!baseMap.has(id)) {
      rawAdded.push(headFinding);
    } else {
      const baseFinding = baseMap.get(id)!;
      const headHard = getHardReach(headReport, id);
      const baseHard = getHardReach(baseReport, id);
      const hardReachDelta = headHard - baseHard;

      const headDegraded = getDegradedReach(headReport, id);
      const baseDegraded = getDegradedReach(baseReport, id);
      const degradedReachDelta = headDegraded - baseDegraded;

      let daysDelta: number | null = null;
      if (headFinding.daysRemaining !== null && baseFinding.daysRemaining !== null) {
        daysDelta = headFinding.daysRemaining - baseFinding.daysRemaining;
      }

      // Collect base propagating edges
      const baseEdgeSet = new Set<string>();
      if (baseData.graphStore) {
        const baseRev = reverseTraverse(baseFinding.nodeId, baseData.graphStore);
        const baseNodes = new Set([
          ...baseRev.hardNodes,
          ...baseRev.degradedNodes,
          baseFinding.nodeId,
        ]);
        for (const edge of baseData.graphStore.getAllEdges()) {
          if (baseNodes.has(edge.from) && baseNodes.has(edge.to)) {
            baseEdgeSet.add(
              `${edge.from}->${edge.to}:${edge.kind}:${edge.evidence?.file}:${edge.evidence?.line}`,
            );
          }
        }
      }
      const baseImpact = baseReport.impacts?.find((i) => i.findingId === id);
      for (const p of baseImpact?.paths ?? []) {
        for (const e of p.edges) {
          baseEdgeSet.add(`${e.from}->${e.to}:${e.kind}:${e.evidence.file}:${e.evidence.line}`);
        }
      }

      // Collect head propagating edges not in base
      const newEdgesMap = new Map<string, DiffNewEdge>();
      if (headData.graphStore) {
        const headRev = reverseTraverse(headFinding.nodeId, headData.graphStore);
        const headNodes = new Set([
          ...headRev.hardNodes,
          ...headRev.degradedNodes,
          headFinding.nodeId,
        ]);
        for (const edge of headData.graphStore.getAllEdges()) {
          if (headNodes.has(edge.from) && headNodes.has(edge.to)) {
            const key = `${edge.from}->${edge.to}:${edge.kind}:${edge.evidence?.file}:${edge.evidence?.line}`;
            if (!baseEdgeSet.has(key) && !newEdgesMap.has(key)) {
              newEdgesMap.set(key, {
                from: edge.from,
                to: edge.to,
                kind: edge.kind,
                evidence: {
                  file: edge.evidence?.file ?? '',
                  line: edge.evidence?.line ?? 1,
                  snippetRef: edge.evidence?.snippetRef,
                  description: edge.evidence?.description,
                },
              });
            }
          }
        }
      }
      const headImpact = headReport.impacts?.find((i) => i.findingId === id);
      for (const p of headImpact?.paths ?? []) {
        for (const e of p.edges) {
          const key = `${e.from}->${e.to}:${e.kind}:${e.evidence.file}:${e.evidence.line}`;
          if (!baseEdgeSet.has(key) && !newEdgesMap.has(key)) {
            newEdgesMap.set(key, {
              from: e.from,
              to: e.to,
              kind: e.kind,
              evidence: {
                file: e.evidence.file,
                line: e.evidence.line,
                snippetRef: e.evidence.snippetRef,
                description: e.evidence.description,
              },
            });
          }
        }
      }

      const newEdges = Array.from(newEdgesMap.values()).sort((a, b) => {
        const cFile = compareCodepoints(a.evidence.file, b.evidence.file);
        if (cFile !== 0) return cFile;
        if (a.evidence.line !== b.evidence.line) return a.evidence.line - b.evidence.line;
        const cFrom = compareCodepoints(a.from, b.from);
        if (cFrom !== 0) return cFrom;
        return compareCodepoints(a.to, b.to);
      });

      if (
        headFinding.severity !== baseFinding.severity ||
        hardReachDelta !== 0 ||
        degradedReachDelta !== 0 ||
        (daysDelta !== null && daysDelta !== 0) ||
        newEdges.length > 0
      ) {
        changedFindings.push({
          before: baseFinding,
          after: headFinding,
          reachDelta: hardReachDelta,
          hardReachDelta,
          degradedReachDelta,
          daysDelta,
          newEdges,
        });
      }
    }
  }

  const baseIdsSorted = [...baseMap.keys()].sort(compareCodepoints);
  for (const id of baseIdsSorted) {
    const baseFinding = baseMap.get(id)!;
    if (!headMap.has(id)) {
      rawResolved.push(baseFinding);
    }
  }

  // Rename-aware matching for unmatched findings (e.g., moved certificate or renamed file)
  const usedBaseIds = new Set<string>();
  const addedFindings: Finding[] = [];
  for (const headF of rawAdded) {
    let matchedBase: Finding | undefined;
    let matchReason: string | undefined;
    for (const baseF of rawResolved) {
      if (usedBaseIds.has(baseF.id)) continue;
      const reason = findRenameMatchReason(baseF, headF);
      if (reason) {
        matchedBase = baseF;
        matchReason = reason;
        break;
      }
    }
    if (matchedBase && matchReason) {
      usedBaseIds.add(matchedBase.id);
      renamedFindings.push({
        before: matchedBase,
        after: headF,
        oldPath: matchedBase.evidence[0]?.file ?? '',
        newPath: headF.evidence[0]?.file ?? '',
        matchReason,
      });
    } else {
      addedFindings.push(headF);
    }
  }
  const resolvedFindings = rawResolved.filter((b) => !usedBaseIds.has(b.id));

  addedFindings.sort((a, b) => compareCodepoints(a.id, b.id));
  resolvedFindings.sort((a, b) => compareCodepoints(a.id, b.id));
  changedFindings.sort((a, b) => compareCodepoints(a.before.id, b.before.id));
  renamedFindings.sort((a, b) => compareCodepoints(a.after.id, b.after.id));

  const baseHardReach = (baseReport.impacts ?? []).reduce((acc, i) => acc + i.hardReach, 0);
  const headHardReach = (headReport.impacts ?? []).reduce((acc, i) => acc + i.hardReach, 0);
  const baseDegradedReach = (baseReport.impacts ?? []).reduce((acc, i) => acc + i.degradedReach, 0);
  const headDegradedReach = (headReport.impacts ?? []).reduce((acc, i) => acc + i.degradedReach, 0);

  const diff: DiffResult = {
    addedFindings,
    resolvedFindings,
    changedFindings,
    ...(renamedFindings.length > 0 ? { renamedFindings } : {}),
    totalHardReachDelta: headHardReach - baseHardReach,
    totalDegradedReachDelta: headDegradedReach - baseDegradedReach,
  };

  if (options.format === 'json') {
    return {
      diff,
      formatted: stableStringify(diff, 2),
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
    lines.push(
      `| Finding ID | Severity Shift | Hard Reach Delta | Degraded Reach Delta | Days Left Delta |`,
    );
    lines.push(`|---|---|---|---|---|`);
    for (const ch of changedFindings) {
      lines.push(
        `| \`${ch.before.id.slice(0, 12)}...\` | ${ch.before.severity} -> ${ch.after.severity} | ${
          ch.hardReachDelta > 0 ? '+' : ''
        }${ch.hardReachDelta} | ${ch.degradedReachDelta > 0 ? '+' : ''}${
          ch.degradedReachDelta
        } | ${ch.daysDelta !== null ? `${ch.daysDelta}d` : 'N/A'} |`,
      );
    }
    lines.push(``);

    for (const ch of changedFindings) {
      if (ch.newEdges && ch.newEdges.length > 0) {
        lines.push(`##### Propagating Edges Delta: \`${ch.before.id.slice(0, 12)}...\``);
        lines.push(`| Edge | Kind | Location | Evidence |`);
        lines.push(`|---|---|---|---|`);
        for (const e of ch.newEdges) {
          const loc = `\`${e.evidence.file}:${e.evidence.line}\``;
          const desc = e.evidence.description
            ? escapeTableCell(e.evidence.description)
            : e.evidence.snippetRef
              ? `\`${escapeTableCell(e.evidence.snippetRef)}\``
              : '-';
          lines.push(`| \`${e.from}\` -> \`${e.to}\` | \`${e.kind}\` | ${loc} | ${desc} |`);
        }
        lines.push(``);
      }
    }
  }

  if (renamedFindings.length > 0) {
    lines.push(`#### 📦 Renamed / Moved Findings (${renamedFindings.length})`);
    lines.push(`| Detector | Old Location | New Location | Reason |`);
    lines.push(`|---|---|---|---|`);
    for (const rn of renamedFindings) {
      lines.push(
        `| \`${rn.after.detectorId}\` | \`${escapeTableCell(rn.oldPath)}\` | \`${escapeTableCell(rn.newPath)}\` | ${escapeTableCell(rn.matchReason)} |`,
      );
    }
    lines.push(``);
  }

  if (
    addedFindings.length === 0 &&
    resolvedFindings.length === 0 &&
    changedFindings.length === 0 &&
    renamedFindings.length === 0
  ) {
    lines.push(`No temporal failure changes detected.`);
  }

  return {
    diff,
    formatted: lines.join('\n'),
  };
}
