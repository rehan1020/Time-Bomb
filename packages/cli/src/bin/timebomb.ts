#!/usr/bin/env node
import { parseArgs } from 'node:util';
import process from 'node:process';
import { InvalidTimeArgumentError, parseHorizonDuration } from '@timebomb/core';
import { runScan } from '../commands/scan.js';
import { runExplain } from '../commands/explain.js';
import { runWhatIf } from '../commands/whatif.js';
import { runWhyCritical } from '../commands/why-critical.js';
import { runChokepoints } from '../commands/chokepoints.js';
import { runDiff } from '../commands/diff.js';

const HELP_TEXT = `
💣 Timebomb - Static Analyzer for Latent Temporal Failures

Usage:
  timebomb <command> [options]

Commands:
  scan [path]              Scan repository, run detectors, compute reach and write report
  explain <finding-id>     Trace blast radius and causal paths for a specific finding
  whatif <node> [--date D] Simulate hypothetical failure of a node or all items expiring by date
  why-critical <entry>     Reverse traversal: find ranked latent failure sources compromising an entry point
  chokepoints [--top N]    Rank single points of failure (SPOFs) by downstream reach
  diff <base> <head>       Compare two reports or scans and show failure/reach deltas

Global Options:
  --now <date>             Inject simulated clock (YYYY-MM-DD or ISO-8601 with Z/offset)
  --horizon <duration>     Upcoming finding horizon window (default: 730d)
  --format <fmt>           Output format: markdown, json, sarif, html (default: markdown)
  --config <path>          Path to .timebomb.yml configuration file
  --min-confidence <conf>  Minimum detector confidence: exact or heuristic
  --fail-on <severity>     Exit code 1 if findings meet or exceed severity (critical, high, medium, low)
  --output, -o <file>      Write report to file instead of stdout
  --graph-out <file>       Write dependency graph JSON to file (opt-in)
  --repo-ref <ref>         Repository name or commit reference (default: not specified)
  --include-experimental   Include experimental tier detectors in analysis
  --fail-on-incomplete     Exit code 5 if scan was truncated/incomplete
  --cache-dir <dir>        Store external content-hash parse cache in <dir>
  --no-cache               Disable parse cache
  --workers <n>            Number of parse worker threads (default: 1)
  --watchdog-ms <ms>       Outer kill-switch timeout in ms (default: 300000; 0 to disable)
  --help, -h               Show this help text
  --version, -v            Show Timebomb version
`;

async function main() {
  const rawArgs = process.argv.slice(2);

  if (rawArgs.length === 0 || rawArgs.includes('-h') || rawArgs.includes('--help')) {
    console.log(HELP_TEXT);
    process.exit(0);
  }

  if (rawArgs.includes('-v') || rawArgs.includes('--version')) {
    console.log('timebomb v1.1.0');
    process.exit(0);
  }

  const { values, positionals } = parseArgs({
    args: rawArgs,
    options: {
      now: { type: 'string' },
      horizon: { type: 'string' },
      format: { type: 'string' },
      config: { type: 'string' },
      'min-confidence': { type: 'string' },
      'fail-on': { type: 'string' },
      output: { type: 'string', short: 'o' },
      'graph-out': { type: 'string' },
      'output-graph': { type: 'string' },
      'repo-ref': { type: 'string' },
      'include-experimental': { type: 'boolean' },
      'fail-on-incomplete': { type: 'boolean' },
      'cache-dir': { type: 'string' },
      'no-cache': { type: 'boolean' },
      workers: { type: 'string' },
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

  // Outer CLI watchdog (DET-2): hard kill-switch only; never affects scan output or writes partial valid reports.
  const rawWatchdog = values['watchdog-ms'] as string | undefined;
  const watchdogMs = rawWatchdog !== undefined ? Number(rawWatchdog) : 300_000;
  let watchdogTimer: NodeJS.Timeout | undefined;
  if (Number.isFinite(watchdogMs) && watchdogMs > 0) {
    watchdogTimer = setTimeout(() => {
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
    } catch (err: any) {
      clearWatchdog();
      console.error(`Error: ${err.message || err}`);
      process.exit(2);
    }
  }

  const command = positionals[0];

  try {
    switch (command) {
      case 'scan': {
        const repoPath = positionals[1] || '.';
        const { exitCode, output } = await runScan({
          repoPath,
          repoRef: values['repo-ref'] as string | undefined,
          now: values.now as string | undefined,
          horizonDays,
          format: values.format as any,
          configPath: values.config as string | undefined,
          minConfidence: values['min-confidence'] as any,
          failOn: values['fail-on'] as any,
          failOnIncomplete: Boolean(values['fail-on-incomplete']),
          cacheDir: values['cache-dir'] as string | undefined,
          noCache: Boolean(values['no-cache']),
          workers: values.workers ? Math.max(1, Number(values.workers) || 1) : undefined,
          includeExperimental: Boolean(values['include-experimental']),
          output: values.output as string | undefined,
          outputGraph: (values['graph-out'] ?? values['output-graph']) as string | undefined,
        });
        clearWatchdog();
        if (!values.output) {
          console.log(output);
        }
        process.exit(exitCode);
        break;
      }

      case 'explain': {
        const findingId = positionals[1];
        if (!findingId) {
          clearWatchdog();
          console.error('Error: explain requires a <finding-id> argument.');
          process.exit(1);
        }
        const repoPath = (values.path as string) || positionals[2] || '.';
        const output = await runExplain({
          repoPath,
          findingId,
          now: values.now as string | undefined,
          configPath: values.config as string | undefined,
        });
        clearWatchdog();
        console.log(output);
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
        console.log(output);
        break;
      }

      case 'why-critical': {
        const entryPoint = positionals[1];
        if (!entryPoint) {
          clearWatchdog();
          console.error('Error: why-critical requires an <entry-point> argument.');
          process.exit(1);
        }
        const repoPath = (values.path as string) || positionals[2] || '.';
        const output = await runWhyCritical({
          repoPath,
          entryPoint,
          now: values.now as string | undefined,
          configPath: values.config as string | undefined,
        });
        clearWatchdog();
        console.log(output);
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
        console.log(output);
        break;
      }

      case 'diff': {
        const base = positionals[1];
        const head = positionals[2];
        if (!base || !head) {
          clearWatchdog();
          console.error('Error: diff requires <base> and <head> arguments.');
          process.exit(1);
        }
        const { formatted } = await runDiff({
          base,
          head,
          format: values.format as any,
          now: values.now as string | undefined,
        });
        clearWatchdog();
        console.log(formatted);
        break;
      }

      default:
        clearWatchdog();
        console.error(`Unknown command '${command}'. Run 'timebomb --help' for usage.`);
        process.exit(1);
    }
  } catch (err: any) {
    clearWatchdog();
    console.error(`Error: ${err.message || err}`);
    if (err instanceof InvalidTimeArgumentError || err?.exitCode === 2) {
      process.exit(2);
    }
    process.exit(1);
  }
}

main();
