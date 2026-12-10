#!/usr/bin/env node
/**
 * scripts/determinism-hashes.mjs
 *
 * Standalone process-launch determinism validator.
 * Scans fixtures from two independent temporary directories, verifies byte-identical
 * output across paths, and prints sha256 hashes of all outputs along with resolved
 * runtime environment parameters (Intl timeZone, locale, process.version, process.platform).
 *
 * Fails closed (exit non-zero) if:
 * 1. Outputs differ across copies (DET-1 violation).
 * 2. Requested TZ environment variable did not take effect in the runtime.
 * 3. Requested LANG/LC_ALL locale language did not take effect in the runtime (except for C/POSIX).
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { runPipeline } from '../packages/cli/dist/pipeline.js';
import { stableStringify } from '../packages/schema/dist/index.js';
import {
  renderJsonReport,
  renderMarkdownReport,
  renderSarifJson,
} from '../packages/report/dist/index.js';

export const PINNED_NOW = '2026-12-10T00:00:00.000Z';
export const TARGET_FIXTURES = ['cascade-basic', 'linkage-all'];
const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FROZEN_EOL_SNAPSHOT = JSON.parse(
  fs.readFileSync(path.join(ROOT_DIR, 'fixtures/wp5-eol/frozen-golden-snapshot.json'), 'utf-8'),
);

/**
 * Computes deterministic SHA-256 hash of a string or Buffer.
 */
export function computeSha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

/**
 * Verifies that the requested TZ and locale environment settings took effect.
 */
export function verifyEnvironment(env, resolved) {
  // 1. Verify TZ if requested
  if (env.TZ) {
    let canonicalRequested;
    try {
      canonicalRequested = Intl.DateTimeFormat(undefined, {
        timeZone: env.TZ,
      }).resolvedOptions().timeZone;
    } catch {
      return { valid: false, error: `Requested TZ "${env.TZ}" is an invalid IANA timezone` };
    }
    if (resolved.timeZone !== env.TZ && resolved.timeZone !== canonicalRequested) {
      return {
        valid: false,
        error: `Requested TZ "${env.TZ}" did not take effect (canonical: "${canonicalRequested}", resolved: "${resolved.timeZone}")`,
      };
    }
  }

  // 2. Verify LANG / LC_ALL if requested
  const reqLocale = env.LC_ALL || env.LANG;
  if (reqLocale) {
    const isC = reqLocale === 'C' || reqLocale === 'POSIX' || reqLocale.startsWith('C.');
    if (!isC) {
      const reqLang = reqLocale.split(/[-_.]/)[0].toLowerCase();
      const resLang = resolved.locale.split(/[-_.]/)[0].toLowerCase();
      if (reqLang !== resLang) {
        return {
          valid: false,
          error: `Requested locale "${reqLocale}" (language "${reqLang}") did not take effect (resolved locale: "${resolved.locale}", language "${resLang}")`,
        };
      }
    }
  }

  return { valid: true };
}

/**
 * Compares two sets of named file outputs for byte equality.
 */
export function compareOutputs(outputsA, outputsB) {
  const diffs = [];
  const allKeys = Array.from(new Set([...Object.keys(outputsA), ...Object.keys(outputsB)])).sort();
  for (const key of allKeys) {
    if (outputsA[key] !== outputsB[key]) {
      diffs.push(`Output mismatch for ${key}`);
    }
  }
  return { identical: diffs.length === 0, diffs };
}

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(s, d);
    } else {
      fs.copyFileSync(s, d);
    }
  }
}

/**
 * Scans a fixture from two distinct temp copies and returns the verified SHA-256 hashes.
 */
export async function scanFixture(fixtureName, fixtureDir, now = PINNED_NOW) {
  const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), `timebomb-det-${fixtureName}-`));
  const dir1 = path.join(tempBase, 'copy1');
  const dir2 = path.join(tempBase, 'copy2');

  try {
    copyDirRecursive(fixtureDir, dir1);
    copyDirRecursive(fixtureDir, dir2);

    const graphOut1 = path.join(dir1, 'graph.json');
    const graphOut2 = path.join(dir2, 'graph.json');

    // Run copy 1
    const res1 = await runPipeline({
      repoPath: dir1,
      repoRef: fixtureName,
      now,
      eolSnapshot: FROZEN_EOL_SNAPSHOT,
    });
    const reportJson1 = renderJsonReport(res1.report);
    const graphJson1 =
      stableStringify(res1.graphStore.toGraph(fixtureName, res1.report.clock.now), 2) + '\n';
    const reportMd1 =
      renderMarkdownReport(res1.report, { breakdowns: res1.findingBreakdowns }) + '\n';
    const reportSarif1 = renderSarifJson(res1.report) + '\n';
    fs.writeFileSync(graphOut1, graphJson1, 'utf-8');

    // Run copy 2
    const res2 = await runPipeline({
      repoPath: dir2,
      repoRef: fixtureName,
      now,
      eolSnapshot: FROZEN_EOL_SNAPSHOT,
    });
    const reportJson2 = renderJsonReport(res2.report);
    const graphJson2 =
      stableStringify(res2.graphStore.toGraph(fixtureName, res2.report.clock.now), 2) + '\n';
    const reportMd2 =
      renderMarkdownReport(res2.report, { breakdowns: res2.findingBreakdowns }) + '\n';
    const reportSarif2 = renderSarifJson(res2.report) + '\n';
    fs.writeFileSync(graphOut2, graphJson2, 'utf-8');

    // Verify cross-copy byte determinism
    const comparison = compareOutputs(
      {
        'report.json': reportJson1,
        'graph.json': graphJson1,
        'report.md': reportMd1,
        'report.sarif': reportSarif1,
      },
      {
        'report.json': reportJson2,
        'graph.json': graphJson2,
        'report.md': reportMd2,
        'report.sarif': reportSarif2,
      },
    );

    if (!comparison.identical) {
      throw new Error(
        `Cross-path determinism failure in fixture ${fixtureName}: ${comparison.diffs.join(', ')}`,
      );
    }

    return {
      'report.json': computeSha256(reportJson1),
      'graph.json': computeSha256(graphJson1),
      'report.md': computeSha256(reportMd1),
      'report.sarif': computeSha256(reportSarif1),
    };
  } finally {
    fs.rmSync(tempBase, { recursive: true, force: true });
  }
}

export async function main() {
  const resolved = {
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    locale: Intl.DateTimeFormat().resolvedOptions().locale,
    nodeVersion: process.version,
    platform: process.platform,
  };

  // Step 1: Validate environment took effect
  const envCheck = verifyEnvironment(process.env, resolved);
  if (!envCheck.valid) {
    console.error(`[determinism-hashes] FAILED environment check: ${envCheck.error}`);
    process.exit(1);
  }

  // Parse CLI arguments
  const args = process.argv.slice(2);
  let outFile = null;
  let now = PINNED_NOW;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out' && args[i + 1]) {
      outFile = args[++i];
    } else if (args[i] === '--now' && args[i + 1]) {
      now = args[++i];
    }
  }

  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const rootDir = path.resolve(__dirname, '..');

  const lines = [];
  lines.push(
    `ENV: timeZone=${resolved.timeZone} locale=${resolved.locale} node=${resolved.nodeVersion} platform=${resolved.platform}`,
  );

  for (const fixture of TARGET_FIXTURES) {
    const fixtureDir = path.join(rootDir, 'fixtures', fixture);
    if (!fs.existsSync(fixtureDir)) {
      console.error(`[determinism-hashes] Error: fixture directory ${fixtureDir} not found`);
      process.exit(1);
    }

    const hashes = await scanFixture(fixture, fixtureDir, now);
    for (const [file, hash] of Object.entries(hashes)) {
      lines.push(`${fixture}/${file} ${hash}`);
    }
  }

  const outputText = lines.join('\n') + '\n';
  process.stdout.write(outputText);

  if (outFile) {
    fs.writeFileSync(outFile, outputText, 'utf-8');
  }
}

// Execute when run directly as CLI
const isDirectEntry =
  process.argv[1] && path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);

if (isDirectEntry) {
  main().catch((err) => {
    console.error('[determinism-hashes] Error:', err);
    process.exit(1);
  });
}
