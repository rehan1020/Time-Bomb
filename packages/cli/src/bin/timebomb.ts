#!/usr/bin/env node
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import process from 'node:process';
import {
  ConfigValidationError,
  InvalidTimeArgumentError,
  parseHorizonDuration,
} from '@rehan-shashi/timebomb-core';
import { runScan, cleanupActiveTempFiles } from '../commands/scan.js';
import { runExplain } from '../commands/explain.js';
import { runExplainRule } from '../commands/explain-rule.js';
import { runWhatIf } from '../commands/whatif.js';
import { runWhyCritical } from '../commands/why-critical.js';
import { runChokepoints } from '../commands/chokepoints.js';
import { runDiff } from '../commands/diff.js';

const HELP_TEXT = `
Timebomb - Static Analyzer for Latent Temporal Failures

Usage:
  timebomb <command> [options]

Commands:
  scan [path]              Scan repository, run detectors, compute reach and write report
  explain <finding-id>     Trace blast radius and causal paths for a specific finding
  explain-rule <rule-id>   Show rule signal, confidence tier, limitations, and remediation text
  whatif <node> [--date D] Simulate hypothetical failure of a node or all items expiring by date
  why-critical <entry>     Reverse traversal: find ranked latent failure sources compromising an entry point
  chokepoints [--top N]    Rank single points of failure (SPOFs) by downstream reach
  diff <base> <head>       Compare two reports or scans and show failure/reach deltas

Exit Codes:
  0  Clean per --fail-on gate
  1  --fail-on gate matched unsuppressed findings
  2  Usage, config, waiver, or output-path validation error (TBE-2xxx)
  3  Internal error (TBE-3xxx)
  4  Watchdog timeout abort (TBE-0004)
  5  Incomplete scan with --fail-on-incomplete

Global Options:
  --now <date>             Inject simulated clock (YYYY-MM-DD or ISO-8601 with Z/offset)
  --horizon <duration>     Upcoming finding horizon window (default: 730d)
  --format <fmt>           Output format(s): markdown, json, sarif, html (comma-separated allowed)
  --config <path>          Path to .timebomb.yml configuration file
  --baseline <path>        Path to baseline JSON of accepted finding IDs
  --min-confidence <conf>  Minimum detector confidence: exact or heuristic
  --fail-on <expr>         Exit 1 predicate (severity, confidence>=exact, days<=N, status=..., none)
  --fail-on-incomplete     Exit 5 if scan was truncated or incomplete
  --output, -o <file>      Write report atomically to file(s) instead of stdout
  --graph-out <file>       Write dependency graph JSON to file (opt-in)
  --allow-write-in-repo    Allow writing --output/--graph-out inside scanned repository tree
  --repo-ref <ref>         Repository name or commit reference (default: not specified)
  --include-experimental   Include experimental tier detectors in analysis
  --cache-dir <dir>        Store external content-hash parse cache in <dir>
  --no-cache               Disable parse cache
  --workers <n>            Number of parse worker threads (default: 1)
  --quiet, -q              Suppress non-error stderr warnings
  --debug                  Emit diagnostic debug telemetry to stderr only
  --timings                Emit deterministic phase timing metrics to stderr only
  --watchdog-ms <ms>       Outer kill-switch timeout in ms (default: 300000; 0 to disable)
  --help, -h               Show this help text
  --version, -v            Show Timebomb version
`;

async function main() {
  process.stdout.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EPIPE') {
      process.exit(0);
    }
  });

  const onSignal = () => {
    cleanupActiveTempFiles();
    process.exit(130);
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  const rawArgs = process.argv.slice(2);

  if (rawArgs.length === 0 || rawArgs.includes('-h') || rawArgs.includes('--help')) {
    process.stdout.write(HELP_TEXT + '\n');
    process.exit(0);
  }

  if (rawArgs.includes('-v') || rawArgs.includes('--version')) {
    process.stdout.write('timebomb v1.1.0\n');
    process.exit(0);
  }

  let parsedArgs: ReturnType<typeof parseArgs>;
  try {
    parsedArgs = parseArgs({
      args: rawArgs,
      options: {
        now: { type: 'string' },
        horizon: { type: 'string' },
        format: { type: 'string' },
        config: { type: 'string' },
        baseline: { type: 'string' },
        'min-confidence': { type: 'string' },
        'fail-on': { type: 'string' },
        'fail-on-incomplete': { type: 'boolean' },
        output: { type: 'string', short: 'o' },
        'graph-out': { type: 'string' },
        'output-graph': { type: 'string' },
        'allow-write-in-repo': { type: 'boolean' },
        'repo-ref': { type: 'string' },
        'include-experimental': { type: 'boolean' },
        'cache-dir': { type: 'string' },
        'no-cache': { type: 'boolean' },
        workers: { type: 'string' },
        quiet: { type: 'boolean', short: 'q' },
        debug: { type: 'boolean' },
        timings: { type: 'boolean' },
        'watchdog-ms': { type: 'string' },
        date: { type: 'string' },
        top: { type: 'string' },
        path: { type: 'string', short: 'p' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
      allowPositionals: true,
      strict: false,
    });
  } catch (err: unknown) {
    process.stderr.write(`Error TBE-2000: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(2);
  }

  const { values, positionals } = parsedArgs;
  const isDebug = Boolean(values.debug);
  const showTimings = Boolean(values.timings);
  const isQuiet = Boolean(values.quiet);
  const startWallNs = showTimings ? process.hrtime.bigint() : 0n;

  // Outer CLI watchdog (DET-2): hard kill-switch only; never affects scan output or writes partial valid reports.
  const rawWatchdog = values['watchdog-ms'] as string | undefined;
  const watchdogMs = rawWatchdog !== undefined ? Number(rawWatchdog) : 300_000;
  let watchdogTimer: NodeJS.Timeout | undefined;
  if (Number.isFinite(watchdogMs) && watchdogMs > 0) {
    watchdogTimer = setTimeout(() => {
      cleanupActiveTempFiles();
      process.stderr.write(
        `Error TBE-0004: Watchdog kill-switch aborted execution after ${watchdogMs}ms.\n`,
      );
      process.exit(4);
    }, watchdogMs);
    watchdogTimer.unref();
  }
  const clearWatchdog = () => {
    if (watchdogTimer) clearTimeout(watchdogTimer);
  };

  const rawHorizon = values.horizon as string | undefined;
  let horizonDays: number | undefined;
  if (rawHorizon !== undefined) {
    try {
      horizonDays = parseHorizonDuration(rawHorizon);
    } catch (err: unknown) {
      clearWatchdog();
      process.stderr.write(`Error TBE-2003: ${err instanceof Error ? err.message : String(err)}\n`);
      process.exit(2);
    }
  }

  const command = positionals[0];

  if (isDebug) {
    process.stderr.write(`[DEBUG] command=${command} noColor=${Boolean(process.env.NO_COLOR)}\n`);
  }

  try {
    switch (command) {
      case 'scan': {
        const repoPath = positionals[1] || '.';
        const cfgArg = values.config as string | undefined;
        if (cfgArg && !fs.existsSync(cfgArg)) {
          throw new ConfigValidationError('TBE-2001', `Configuration file not found: ${cfgArg}`);
        }
        const { exitCode, output } = await runScan({
          repoPath,
          repoRef: values['repo-ref'] as string | undefined,
          now: values.now as string | undefined,
          horizonDays,
          format: values.format as string | undefined,
          configPath: cfgArg,
          baselinePath: values.baseline as string | undefined,
          minConfidence: values['min-confidence'] as 'exact' | 'heuristic' | undefined,
          failOn: values['fail-on'] as string | undefined,
          failOnIncomplete: Boolean(values['fail-on-incomplete']),
          allowWriteInRepo: Boolean(values['allow-write-in-repo']),
          disallowWriteInRepo: !values['allow-write-in-repo'],
          includeExperimental: Boolean(values['include-experimental']),
          cacheDir: values['cache-dir'] as string | undefined,
          noCache: Boolean(values['no-cache']),
          workers: values.workers ? Math.max(1, Number(values.workers) || 1) : undefined,
          output: values.output as string | undefined,
          outputGraph: (values['graph-out'] ?? values['output-graph']) as string | undefined,
          quiet: isQuiet,
        });
        clearWatchdog();
        if (showTimings) {
          const elapsedMs = Number(process.hrtime.bigint() - startWallNs) / 1_000_000;
          process.stderr.write(`[TIMINGS] timings: totalMs=${elapsedMs.toFixed(2)}\n`);
        }
        if (!values.output) {
          process.stdout.write(output + '\n');
        }
        process.exit(exitCode);
        break;
      }

      case 'explain-rule': {
        const ruleId = positionals[1];
        if (!ruleId) {
          clearWatchdog();
          process.stderr.write('Error TBE-2008: explain-rule requires a <rule-id> argument.\n');
          process.exit(2);
        }
        const docText = runExplainRule(ruleId);
        clearWatchdog();
        process.stdout.write(docText + '\n');
        break;
      }

      case 'explain': {
        const findingId = positionals[1];
        if (!findingId) {
          clearWatchdog();
          process.stderr.write('Error TBE-2009: explain requires a <finding-id> argument.\n');
          process.exit(2);
        }
        const repoPath = (values.path as string) || positionals[2] || '.';
        const output = await runExplain({
          repoPath,
          findingId,
          now: values.now as string | undefined,
          configPath: values.config as string | undefined,
        });
        clearWatchdog();
        process.stdout.write(output + '\n');
        break;
      }

      case 'whatif': {
        const target = positionals[1];
        const repoPath = (values.path as string) || positionals[2] || '.';
        const output = await runWhatIf({
          repoPath,
          target,
          date: values.date as string | undefined,
          now: values.now as string | undefined,
          configPath: values.config as string | undefined,
        });
        clearWatchdog();
        process.stdout.write(output + '\n');
        break;
      }

      case 'why-critical': {
        const entryPoint = positionals[1];
        if (!entryPoint) {
          clearWatchdog();
          process.stderr.write(
            'Error TBE-2009: why-critical requires an <entry-point> argument.\n',
          );
          process.exit(2);
        }
        const repoPath = (values.path as string) || positionals[2] || '.';
        const output = await runWhyCritical({
          repoPath,
          entryPoint,
          now: values.now as string | undefined,
          configPath: values.config as string | undefined,
        });
        clearWatchdog();
        process.stdout.write(output + '\n');
        break;
      }

      case 'chokepoints': {
        const repoPath = (values.path as string) || positionals[1] || '.';
        const top = values.top ? parseInt(values.top as string, 10) : 10;
        const output = await runChokepoints({
          repoPath,
          top,
          now: values.now as string | undefined,
          configPath: values.config as string | undefined,
        });
        clearWatchdog();
        process.stdout.write(output + '\n');
        break;
      }

      case 'diff': {
        const base = positionals[1];
        const head = positionals[2];
        if (!base || !head) {
          clearWatchdog();
          process.stderr.write('Error TBE-2009: diff requires <base> and <head> arguments.\n');
          process.exit(2);
        }
        const { formatted } = await runDiff({
          base,
          head,
          format: values.format as 'markdown' | 'json' | undefined,
          now: values.now as string | undefined,
        });
        clearWatchdog();
        process.stdout.write(formatted + '\n');
        break;
      }

      default:
        clearWatchdog();
        process.stderr.write(
          `Error TBE-2000: Unknown command '${command}'. Run 'timebomb --help' for usage.\n`,
        );
        process.exit(2);
    }
  } catch (err: unknown) {
    clearWatchdog();
    cleanupActiveTempFiles();
    if (err instanceof InvalidTimeArgumentError || err instanceof ConfigValidationError) {
      process.stderr.write(`Error ${err.message}\n`);
      process.exit(2);
    }
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.startsWith('TBE-2')) {
      process.stderr.write(`Error ${msg}\n`);
      process.exit(2);
    }
    process.stderr.write(`Error TBE-3000: ${msg}\n`);
    process.exit(3);
  }
}

main();
