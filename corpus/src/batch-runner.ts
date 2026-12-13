import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { runPipeline } from '@rehan-shashi/timebomb';
import {
  Report,
  FindingSeverity,
  Finding,
  CURRENT_SCHEMA_VERSION,
  compareCodepoints,
  stableStringify,
} from '@rehan-shashi/timebomb-schema';
import { DEFAULT_TIMEBOMB_CONFIG, loadTimebombConfig } from '@rehan-shashi/timebomb-core';
import { redactReport } from '@rehan-shashi/timebomb-redact';

export interface RepoTarget {
  name: string;
  path: string;
  commitSha?: string;
}

export interface CorpusStats {
  totalReposScanned: number;
  totalReposSkippedOptOut: number;
  totalReposExcludedSecrets?: number;
  totalFindings: number;
  exactFindingsCount?: number;
  heuristicFindingsCount?: number;
  findingsByDetector: Record<string, number>;
  findingsBySeverity: Record<FindingSeverity, number>;
  urgencyBreakdown: {
    expired: number;
    imminent30d: number;
    near90d: number;
    mediumYear: number;
    distant: number;
    indefinite: number;
  };
  reachDistribution: {
    p50HardReach: number;
    p90HardReach: number;
    maxHardReach: number;
  };
}

export interface CorpusManifest {
  schemaVersion: string;
  toolVersion: string;
  configHash: string;
  eolSnapshotId: string;
  now: string;
  aggregateOnly: boolean;
  repos: Array<{ name: string; commitSha: string }>;
}

const CORPUS_SECRET_RULES: Array<{ kind: string; regex: RegExp }> = [
  { kind: 'pem_private_key', regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g },
  { kind: 'aws_access_key', regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { kind: 'github_pat', regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{20,}\b/g },
  { kind: 'stripe_live_key', regex: /\bsk_live_[0-9a-zA-Z]{16,}\b/g },
];

function detectSensitiveMaterialInRepo(repoDir: string): { secretCount: number; kinds: string[] } {
  let secretCount = 0;
  const kinds = new Set<string>();
  const stack = [repoDir];
  let visitedFiles = 0;

  while (stack.length > 0 && visitedFiles < 5000) {
    const cur = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs
        .readdirSync(cur, { withFileTypes: true })
        .sort((a, b) => compareCodepoints(a.name, b.name));
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === 'dist') {
        continue;
      }
      const fullPath = path.join(cur, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile()) {
        visitedFiles++;
        try {
          const stat = fs.statSync(fullPath);
          if (stat.size > 512 * 1024) continue;
          const content = fs.readFileSync(fullPath, 'utf-8');
          for (const rule of CORPUS_SECRET_RULES) {
            rule.regex.lastIndex = 0;
            const matches = content.match(rule.regex);
            if (matches && matches.length > 0) {
              secretCount += matches.length;
              kinds.add(rule.kind);
            }
          }
        } catch {
          // Ignore unreadable entries safely
        }
      }
    }
  }

  return { secretCount, kinds: [...kinds].sort(compareCodepoints) };
}

function minimizeFindings(findings: Finding[], includeSnippets: boolean): Finding[] {
  return findings.map((f) => ({
    ...f,
    evidence: f.evidence.map((ev) => ({
      ...ev,
      file: ev.file.replace(/\\/g, '/'),
      snippet: includeSnippets ? ev.snippet : undefined,
    })),
  }));
}

function minimizeCorpusReport(report: Report, includeSnippets: boolean): Report {
  return {
    ...report,
    findings: minimizeFindings(report.findings, includeSnippets),
    suppressedFindings: report.suppressedFindings
      ? minimizeFindings(report.suppressedFindings, includeSnippets)
      : undefined,
    beyondHorizonFindings: report.beyondHorizonFindings
      ? minimizeFindings(report.beyondHorizonFindings, includeSnippets)
      : undefined,
  };
}

function computeStatsFromReports(
  reports: Record<string, Report>,
  skippedOptOut: number,
  excludedSecrets: number,
): CorpusStats {
  const stats: CorpusStats = {
    totalReposScanned: Object.keys(reports).length,
    totalReposSkippedOptOut: skippedOptOut,
    totalReposExcludedSecrets: excludedSecrets,
    totalFindings: 0,
    exactFindingsCount: 0,
    heuristicFindingsCount: 0,
    findingsByDetector: {},
    findingsBySeverity: {
      critical: 0,
      high: 0,
      medium: 0,
      low: 0,
      info: 0,
    },
    urgencyBreakdown: {
      expired: 0,
      imminent30d: 0,
      near90d: 0,
      mediumYear: 0,
      distant: 0,
      indefinite: 0,
    },
    reachDistribution: {
      p50HardReach: 0,
      p90HardReach: 0,
      maxHardReach: 0,
    },
  };

  const allHardReaches: number[] = [];
  for (const repoName of Object.keys(reports).sort(compareCodepoints)) {
    const report = reports[repoName]!;
    for (const finding of report.findings) {
      stats.totalFindings++;
      if (finding.confidence === 'exact') stats.exactFindingsCount!++;
      else stats.heuristicFindingsCount!++;

      stats.findingsByDetector[finding.detectorId] =
        (stats.findingsByDetector[finding.detectorId] ?? 0) + 1;
      stats.findingsBySeverity[finding.severity] =
        (stats.findingsBySeverity[finding.severity] ?? 0) + 1;

      if (finding.daysRemaining === null) {
        stats.urgencyBreakdown.indefinite++;
      } else if (finding.daysRemaining <= 0) {
        stats.urgencyBreakdown.expired++;
      } else if (finding.daysRemaining <= 30) {
        stats.urgencyBreakdown.imminent30d++;
      } else if (finding.daysRemaining <= 90) {
        stats.urgencyBreakdown.near90d++;
      } else if (finding.daysRemaining <= 365) {
        stats.urgencyBreakdown.mediumYear++;
      } else {
        stats.urgencyBreakdown.distant++;
      }
    }
    for (const imp of report.impacts ?? []) {
      allHardReaches.push(imp.hardReach);
    }
  }

  if (allHardReaches.length > 0) {
    allHardReaches.sort((a, b) => a - b);
    stats.reachDistribution.p50HardReach =
      allHardReaches[Math.floor(allHardReaches.length * 0.5)] ?? 0;
    stats.reachDistribution.p90HardReach =
      allHardReaches[Math.floor(allHardReaches.length * 0.9)] ?? 0;
    stats.reachDistribution.maxHardReach = allHardReaches[allHardReaches.length - 1] ?? 0;
  }

  return stats;
}

function renderSummaryMarkdown(stats: CorpusStats): string {
  return `# Timebomb Corpus Analysis Summary

- **Total Repositories Scanned**: ${stats.totalReposScanned}
- **Repositories Skipped (Opt-out)**: ${stats.totalReposSkippedOptOut}
- **Repositories Excluded (Sensitive Material)**: ${stats.totalReposExcludedSecrets ?? 0}
- **Total Latent Findings Detected**: ${stats.totalFindings} (Exact: ${stats.exactFindingsCount ?? 0}, Heuristic: ${stats.heuristicFindingsCount ?? 0})

## Urgency Breakdown
- **Already Expired**: ${stats.urgencyBreakdown.expired}
- **Imminent (<= 30 Days)**: ${stats.urgencyBreakdown.imminent30d}
- **Near-term (31 - 90 Days)**: ${stats.urgencyBreakdown.near90d}
- **Medium-term (91 - 365 Days)**: ${stats.urgencyBreakdown.mediumYear}
- **Distant (> 365 Days)**: ${stats.urgencyBreakdown.distant}
- **Indefinite Trigger**: ${stats.urgencyBreakdown.indefinite}

## Downstream Reach Statistics (Lower Bound)
- **p50 Hard Reach**: ${stats.reachDistribution.p50HardReach} nodes
- **p90 Hard Reach**: ${stats.reachDistribution.p90HardReach} nodes
- **Max Hard Reach**: ${stats.reachDistribution.maxHardReach} nodes
`;
}

export function loadOptOutList(optOutFilePath: string): string[] {
  if (!fs.existsSync(optOutFilePath)) return [];
  const content = fs.readFileSync(optOutFilePath, 'utf-8');
  return content
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
}

export function isOptedOut(repoName: string, optOutPatterns: string[]): boolean {
  for (const pattern of optOutPatterns) {
    if (pattern.endsWith('/*')) {
      const prefix = pattern.slice(0, -2);
      if (repoName.startsWith(prefix)) return true;
    } else if (pattern === repoName) {
      return true;
    }
  }
  return false;
}

export async function runCorpusBatch(
  targets: RepoTarget[],
  options?: {
    optOutFilePath?: string;
    now?: string;
    outputDir?: string;
    includeRedactedSnippets?: boolean;
    aggregateOnly?: boolean;
  },
): Promise<{ stats: CorpusStats; reports: Record<string, Report>; manifest: CorpusManifest }> {
  const optOutFile = options?.optOutFilePath ?? path.resolve(__dirname, '../opt-out.txt');
  const optOutList = loadOptOutList(optOutFile);
  const includeSnippets = Boolean(options?.includeRedactedSnippets);
  const aggregateOnly = options?.aggregateOnly ?? true;

  let skippedOptOut = 0;
  const reports: Record<string, Report> = {};
  const excludedSecrets: Array<{ repo: string; secretCount: number; kinds: string[] }> = [];
  const manifestRepos: Array<{ name: string; commitSha: string }> = [];
  let eolSnapshotId = 'unknown';

  const sortedTargets = [...targets].sort((a, b) => compareCodepoints(a.name, b.name));

  for (const target of sortedTargets) {
    if (isOptedOut(target.name, optOutList)) {
      skippedOptOut++;
      continue;
    }
    if (!fs.existsSync(target.path)) {
      continue;
    }

    // Check for live credentials / private keys before including in public artifacts (SEC-1)
    const secScan = detectSensitiveMaterialInRepo(target.path);
    if (secScan.secretCount > 0) {
      excludedSecrets.push({
        repo: target.name,
        secretCount: secScan.secretCount,
        kinds: secScan.kinds,
      });
      continue;
    }

    try {
      const result = await runPipeline({
        repoPath: target.path,
        now: options?.now,
      });
      if (result.report.eolSnapshot?.id) {
        eolSnapshotId = result.report.eolSnapshot.id;
      }

      const redacted = redactReport(result.report);
      const minimized = minimizeCorpusReport(redacted, includeSnippets);
      reports[target.name] = minimized;
      manifestRepos.push({
        name: target.name,
        commitSha: target.commitSha ?? 'UNRECORDED_HUMAN_SHA',
      });
    } catch (err) {
      console.warn(`[Corpus] Failed scanning target "${target.name}":`, err);
    }
  }

  const stats = computeStatsFromReports(reports, skippedOptOut, excludedSecrets.length);
  const configHash = crypto
    .createHash('sha256')
    .update(stableStringify(DEFAULT_TIMEBOMB_CONFIG), 'utf-8')
    .digest('hex');

  const manifest: CorpusManifest = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    toolVersion: `timebomb/${CURRENT_SCHEMA_VERSION}`,
    configHash,
    eolSnapshotId,
    now: options?.now ?? 'unspecified',
    aggregateOnly,
    repos: manifestRepos.sort((a, b) => compareCodepoints(a.name, b.name)),
  };

  if (options?.outputDir) {
    fs.mkdirSync(options.outputDir, { recursive: true });
    fs.writeFileSync(
      path.join(options.outputDir, 'summary.json'),
      stableStringify(stats, 2),
      'utf-8',
    );
    fs.writeFileSync(
      path.join(options.outputDir, 'summary.md'),
      renderSummaryMarkdown(stats),
      'utf-8',
    );
    fs.writeFileSync(
      path.join(options.outputDir, 'manifest.json'),
      stableStringify(manifest, 2),
      'utf-8',
    );
    fs.writeFileSync(
      path.join(options.outputDir, 'reports.json'),
      stableStringify(reports, 2),
      'utf-8',
    );

    if (excludedSecrets.length > 0) {
      const privDir = path.join(options.outputDir, 'private');
      fs.mkdirSync(privDir, { recursive: true });
      fs.writeFileSync(
        path.join(privDir, 'excluded-secrets.json'),
        stableStringify(excludedSecrets, 2),
        'utf-8',
      );
    }
  }

  return { stats, reports, manifest };
}

/**
 * Takedown / errata utility: purges opted-out repositories from all corpus artifacts
 * (`reports.json`, `manifest.json`, and regenerated `summary.json`/`summary.md`).
 */
export function applyTakedownOptOut(outputDir: string, removedRepos: string[]): void {
  const removeSet = new Set(removedRepos.map((r) => r.trim()));
  const reportsPath = path.join(outputDir, 'reports.json');
  const manifestPath = path.join(outputDir, 'manifest.json');

  let reports: Record<string, Report> = {};
  if (fs.existsSync(reportsPath)) {
    reports = JSON.parse(fs.readFileSync(reportsPath, 'utf-8')) as Record<string, Report>;
    for (const key of Object.keys(reports)) {
      if (removeSet.has(key)) {
        delete reports[key];
      }
    }
    fs.writeFileSync(reportsPath, stableStringify(reports, 2), 'utf-8');
  }

  let prevSkipped = 0;
  let prevExcluded = 0;
  const summaryPath = path.join(outputDir, 'summary.json');
  if (fs.existsSync(summaryPath)) {
    const oldStats = JSON.parse(fs.readFileSync(summaryPath, 'utf-8')) as Partial<CorpusStats>;
    prevSkipped = (oldStats.totalReposSkippedOptOut ?? 0) + removeSet.size;
    prevExcluded = oldStats.totalReposExcludedSecrets ?? 0;
  }

  const nextStats = computeStatsFromReports(reports, prevSkipped, prevExcluded);
  fs.writeFileSync(summaryPath, stableStringify(nextStats, 2), 'utf-8');
  fs.writeFileSync(path.join(outputDir, 'summary.md'), renderSummaryMarkdown(nextStats), 'utf-8');

  if (fs.existsSync(manifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as CorpusManifest;
    manifest.repos = manifest.repos.filter((r) => !removeSet.has(r.name));
    fs.writeFileSync(manifestPath, stableStringify(manifest, 2), 'utf-8');
  }
}

void loadTimebombConfig;
