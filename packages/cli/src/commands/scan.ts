import fs from 'node:fs';
import path from 'node:path';
import { runPipeline, PipelineOptions } from '../pipeline.js';
import {
  renderMarkdownReport,
  renderJsonReport,
  renderSarifJson,
  renderHtmlReport,
} from '@rehan-shashi/timebomb-report';
import { Report } from '@rehan-shashi/timebomb-schema';
import { ConfigValidationError } from '@rehan-shashi/timebomb-core';
import { writeGraphStreaming } from '@rehan-shashi/timebomb-graph';
import { redactGraph } from '@rehan-shashi/timebomb-redact';
import { evaluateFailOn, parseFailOnExpression } from '../fail-on.js';

const ACTIVE_TEMP_FILES = new Set<string>();

export function cleanupActiveTempFiles(): void {
  for (const tmp of ACTIVE_TEMP_FILES) {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      // Ignore cleanup errors during signal shutdown
    }
    ACTIVE_TEMP_FILES.delete(tmp);
  }
}

export function writeAtomicFileSync(targetPath: string, content: string): void {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const base = path.basename(targetPath);
  const tmpPath = path.join(dir, `.${base}.${process.pid}.tmp`);
  ACTIVE_TEMP_FILES.add(tmpPath);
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
  } finally {
    ACTIVE_TEMP_FILES.delete(tmpPath);
  }
}

function assertNotInsideRepo(
  targetPath: string,
  repoPath: string,
  allowWriteInRepo?: boolean,
): void {
  if (allowWriteInRepo) return;
  const resolvedTarget = path.resolve(targetPath);
  const resolvedRepo = path.resolve(repoPath);
  if (resolvedTarget === resolvedRepo || resolvedTarget.startsWith(resolvedRepo + path.sep)) {
    throw new ConfigValidationError(
      'TBE-2004',
      `Refusing to write output inside scanned repository tree (${resolvedRepo}); pass an external path or --allow-write-in-repo`,
    );
  }
}

export type OutputFormat = 'markdown' | 'json' | 'sarif' | 'html';

export interface ScanCommandOptions extends PipelineOptions {
  format?: OutputFormat | string;
  output?: string;
  outputGraph?: string;
  failOn?: string;
  failOnIncomplete?: boolean;
  allowWriteInRepo?: boolean;
  disallowWriteInRepo?: boolean;
  quiet?: boolean;
}

function renderByFormat(fmt: string, result: Awaited<ReturnType<typeof runPipeline>>): string {
  switch (fmt) {
    case 'json':
      return renderJsonReport(result.report);
    case 'sarif':
      return renderSarifJson(result.report);
    case 'html':
      return renderHtmlReport(
        result.report,
        result.graphStore.toGraph(undefined, result.report.clock.now),
      );
    case 'markdown':
      return renderMarkdownReport(result.report, {
        breakdowns: result.findingBreakdowns,
      });
    default:
      throw new ConfigValidationError(
        'TBE-2006',
        `Unsupported output format '${fmt}'. Expected one of: markdown, json, sarif, html`,
      );
  }
}

export async function runScan(options: ScanCommandOptions): Promise<{
  exitCode: number;
  output: string;
  report: Report;
}> {
  const formats = (options.format ?? 'markdown')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const outputPaths = options.output
    ? options.output
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  if (formats.length === 0) {
    throw new ConfigValidationError('TBE-2006', 'Empty --format argument');
  }
  if (formats.length > 1 && outputPaths.length !== formats.length) {
    throw new ConfigValidationError(
      'TBE-2006',
      `Multiple formats (${formats.join(',')}) require matching --output paths (${formats.length} expected, got ${outputPaths.length})`,
    );
  }
  if (outputPaths.length > 1 && outputPaths.length !== formats.length) {
    throw new ConfigValidationError(
      'TBE-2006',
      `Mismatch between --format count (${formats.length}) and --output count (${outputPaths.length})`,
    );
  }

  if (options.disallowWriteInRepo) {
    for (const outP of outputPaths) {
      assertNotInsideRepo(outP, options.repoPath, options.allowWriteInRepo);
    }
    if (options.outputGraph) {
      assertNotInsideRepo(options.outputGraph, options.repoPath, options.allowWriteInRepo);
    }
  }
  if (options.failOn !== undefined) {
    parseFailOnExpression(options.failOn);
  }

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
    cacheDir: options.cacheDir,
    noCache: options.noCache,
    workers: options.workers,
    maxGraphNodes: options.maxGraphNodes,
    maxGraphEdges: options.maxGraphEdges,
    simulateWorkerFailure: options.simulateWorkerFailure,
    baselinePath: options.baselinePath,
  });

  if (result.staleSnapshot && !options.quiet) {
    process.stderr.write(
      '[WARN] Timebomb EOL snapshot is older than 30 days relative to current clock. Run refresh script to update offline data.\n',
    );
  }

  const formattedOutputs = formats.map((fmt) => renderByFormat(fmt, result));

  if (options.outputGraph) {
    await writeGraphStreaming(
      redactGraph(result.graphStore.toGraph(undefined, result.report.clock.now)),
      options.outputGraph,
    );
  }

  for (let i = 0; i < outputPaths.length; i++) {
    writeAtomicFileSync(outputPaths[i]!, formattedOutputs[i]!);
  }

  const effectiveFailOn = options.failOn;
  let exitCode = 0;
  if (options.failOnIncomplete && result.report.incomplete) {
    exitCode = 5;
  } else if (effectiveFailOn) {
    if (
      evaluateFailOn(effectiveFailOn, result.report.findings, result.config.detectors.overrides)
    ) {
      exitCode = 1;
    }
  }

  return {
    exitCode,
    output: formattedOutputs[0]!,
    report: result.report,
  };
}
