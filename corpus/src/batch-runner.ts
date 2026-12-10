import fs from 'node:fs';
import path from 'node:path';
import { runPipeline } from '@timebomb/cli';
import { Report, FindingSeverity, stableStringify } from '@timebomb/schema';
import { redactReport } from '@timebomb/redact';

export interface RepoTarget {
  name: string;
  path: string;
}

export interface CorpusStats {
  totalReposScanned: number;
  totalReposSkippedOptOut: number;
  totalFindings: number;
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
  },
): Promise<{ stats: CorpusStats; reports: Record<string, Report> }> {
  const optOutFile = options?.optOutFilePath ?? path.resolve(__dirname, '../opt-out.txt');
  const optOutList = loadOptOutList(optOutFile);

  const stats: CorpusStats = {
    totalReposScanned: 0,
    totalReposSkippedOptOut: 0,
    totalFindings: 0,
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

  const reports: Record<string, Report> = {};
  const allHardReaches: number[] = [];

  for (const target of targets) {
    if (isOptedOut(target.name, optOutList)) {
      stats.totalReposSkippedOptOut++;
      continue;
    }

    if (!fs.existsSync(target.path)) {
      continue;
    }

    try {
      const result = await runPipeline({
        repoPath: target.path,
        now: options?.now,
      });

      const redacted = redactReport(result.report);
      stats.totalReposScanned++;
      reports[target.name] = redacted;

      for (const finding of redacted.findings) {
        stats.totalFindings++;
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

      if (result.report.impacts) {
        for (const imp of result.report.impacts) {
          allHardReaches.push(imp.hardReach);
        }
      }
    } catch (err) {
      console.warn(`[Corpus] Failed scanning target "${target.name}":`, err);
    }
  }

  // Calculate reach percentiles
  if (allHardReaches.length > 0) {
    allHardReaches.sort((a, b) => a - b);
    stats.reachDistribution.p50HardReach =
      allHardReaches[Math.floor(allHardReaches.length * 0.5)] ?? 0;
    stats.reachDistribution.p90HardReach =
      allHardReaches[Math.floor(allHardReaches.length * 0.9)] ?? 0;
    stats.reachDistribution.maxHardReach = allHardReaches[allHardReaches.length - 1] ?? 0;
  }

  // Write outputs if directory specified
  if (options?.outputDir) {
    fs.mkdirSync(options.outputDir, { recursive: true });
    fs.writeFileSync(
      path.join(options.outputDir, 'summary.json'),
      stableStringify(stats, 2),
      'utf-8',
    );

    const mdSummary = `# Timebomb Corpus Analysis Summary

- **Total Repositories Scanned**: ${stats.totalReposScanned}
- **Repositories Skipped (Opt-out)**: ${stats.totalReposSkippedOptOut}
- **Total Latent Findings Detected**: ${stats.totalFindings}

## Urgency Breakdown
- **Already Expired**: ${stats.urgencyBreakdown.expired}
- **Imminent (<= 30 Days)**: ${stats.urgencyBreakdown.imminent30d}
- **Near-term (31 - 90 Days)**: ${stats.urgencyBreakdown.near90d}
- **Medium-term (91 - 365 Days)**: ${stats.urgencyBreakdown.mediumYear}
- **Distant (> 365 Days)**: ${stats.urgencyBreakdown.distant}
- **Indefinite Trigger**: ${stats.urgencyBreakdown.indefinite}

## Downstream Reach Statistics
- **p50 Hard Reach**: ${stats.reachDistribution.p50HardReach} nodes
- **p90 Hard Reach**: ${stats.reachDistribution.p90HardReach} nodes
- **Max Hard Reach**: ${stats.reachDistribution.maxHardReach} nodes
`;
    fs.writeFileSync(path.join(options.outputDir, 'summary.md'), mdSummary, 'utf-8');
  }

  return { stats, reports };
}
