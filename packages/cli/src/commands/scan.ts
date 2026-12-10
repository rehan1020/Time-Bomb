import fs from 'node:fs';
import path from 'node:path';
import { runPipeline, PipelineOptions } from '../pipeline.js';
import {
  renderMarkdownReport,
  renderJsonReport,
  renderSarifJson,
  renderHtmlReport,
} from '@timebomb/report';
import { FindingSeverity, Report, stableStringify } from '@timebomb/schema';
import { redactGraph } from '@timebomb/redact';

export function writeAtomicFileSync(targetPath: string, content: string): void {
  const dir = path.dirname(targetPath);
  const base = path.basename(targetPath);
  const tmpPath = path.join(dir, `.${base}.${process.pid}.tmp`);
  try {
    fs.writeFileSync(tmpPath, content, 'utf-8');
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}

export interface ScanCommandOptions extends PipelineOptions {
  format?: 'markdown' | 'json' | 'sarif' | 'html';
  output?: string;
  outputGraph?: string;
  failOn?: FindingSeverity;
}

const SEVERITY_LEVELS: Record<FindingSeverity, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
  info: 0,
};

export async function runScan(options: ScanCommandOptions): Promise<{
  exitCode: number;
  output: string;
  report: Report;
}> {
  const result = await runPipeline({
    repoPath: options.repoPath,
    repoRef: options.repoRef,
    now: options.now,
    horizonDays: options.horizonDays,
    configPath: options.configPath,
    minConfidence: options.minConfidence,
    includeExperimental: options.includeExperimental,
    walkFilesOverride: options.walkFilesOverride,
    onFileBudgetHook: options.onFileBudgetHook,
  });

  if (result.staleSnapshot) {
    console.error(
      '[WARN] Timebomb EOL snapshot is older than 30 days relative to current clock. Run refresh script to update offline data.',
    );
  }

  const format = options.format ?? 'markdown';
  let formattedOutput = '';

  switch (format) {
    case 'json':
      formattedOutput = renderJsonReport(result.report);
      break;
    case 'sarif':
      formattedOutput = renderSarifJson(result.report);
      break;
    case 'html':
      formattedOutput = renderHtmlReport(
        result.report,
        result.graphStore.toGraph(undefined, result.report.clock.now),
      );
      break;
    case 'markdown':
    default:
      formattedOutput = renderMarkdownReport(result.report, {
        breakdowns: result.findingBreakdowns,
      });
      break;
  }

  // Write graph file only when explicitly requested via outputGraph / --graph-out
  if (options.outputGraph) {
    writeAtomicFileSync(
      options.outputGraph,
      stableStringify(
        redactGraph(result.graphStore.toGraph(undefined, result.report.clock.now)),
        2,
      ),
    );
  }

  // Write or print output atomically
  if (options.output) {
    writeAtomicFileSync(options.output, formattedOutput);
  }

  // Check fail-on condition
  let exitCode = 0;
  if (options.failOn) {
    const threshold = SEVERITY_LEVELS[options.failOn] ?? 0;
    const hasFailingFinding = result.report.findings.some(
      (f) => SEVERITY_LEVELS[f.severity] >= threshold,
    );
    if (hasFailingFinding) {
      exitCode = 1;
    }
  }

  return {
    exitCode,
    output: formattedOutput,
    report: result.report,
  };
}
