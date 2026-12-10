#!/usr/bin/env node
/**
 * scripts/refresh-eol.mjs
 *
 * Out-of-band EOL snapshot refresh utility for maintainers & scheduled workflow.
 * Network access is permitted ONLY here (never inside scanner runtime or tests).
 *
 * Usage:
 *   node scripts/refresh-eol.mjs [--dry-run] [--input <path-to-json>] [--override-note "<reason>"]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeSnapshotChecksum,
  validateEolSnapshot,
  checkSnapshotDatesBackward,
} from '../packages/eol-data/dist/index.js';
import { stableStringify } from '../packages/schema/dist/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const SNAPSHOT_PATH = path.join(ROOT_DIR, 'packages/eol-data/src/data/eol-snapshot.json');
const DIST_SNAPSHOT_PATH = path.join(ROOT_DIR, 'packages/eol-data/dist/data/eol-snapshot.json');

async function fetchProductCycles(product) {
  const res = await fetch(`https://endoflife.date/api/${product}.json`, {
    headers: { Accept: 'application/json', 'User-Agent': 'timebomb-eol-refresh/1.0' },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching endoflife.date/api/${product}.json`);
  }
  const raw = await res.json();
  return raw.map((c) => ({
    cycle: String(c.cycle),
    ...(c.releaseDate ? { releaseDate: String(c.releaseDate) } : {}),
    eol: c.eol,
    ...(c.extendedSupport ? { extendedEol: String(c.extendedSupport) } : {}),
    ...(c.latest ? { latest: String(c.latest) } : {}),
    ...(c.lts !== undefined ? { lts: Boolean(c.lts) } : {}),
  }));
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const offlineStampOnly = args.includes('--stamp-checksum');
  const inputIdx = args.indexOf('--input');
  const inputPath = inputIdx !== -1 ? args[inputIdx + 1] : undefined;
  const noteIdx = args.indexOf('--override-note');
  const overrideNote = noteIdx !== -1 ? args[noteIdx + 1] : undefined;

  const existing = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf-8'));
  let candidate = structuredClone(existing);

  if (inputPath) {
    candidate = JSON.parse(fs.readFileSync(path.resolve(inputPath), 'utf-8'));
  } else if (!offlineStampOnly) {
    const fetchDate = new Date().toISOString();
    const runtimes = {};
    for (const product of Object.keys(existing.runtimes)) {
      try {
        runtimes[product] = await fetchProductCycles(product);
      } catch (err) {
        console.warn(`[refresh-eol] Warning fetching ${product}: ${err.message}; keeping existing`);
        runtimes[product] = existing.runtimes[product];
      }
    }
    const operatingSystems = {};
    for (const osName of Object.keys(existing.operatingSystems)) {
      try {
        operatingSystems[osName] = await fetchProductCycles(osName);
      } catch (err) {
        console.warn(`[refresh-eol] Warning fetching ${osName}: ${err.message}; keeping existing`);
        operatingSystems[osName] = existing.operatingSystems[osName];
      }
    }
    candidate = {
      ...existing,
      id: `endoflife-${fetchDate.slice(0, 10)}`,
      source: 'https://endoflife.date/api',
      fetchDate,
      generatedAt: fetchDate,
      runtimes,
      operatingSystems,
    };
  }

  candidate.checksum = computeSnapshotChecksum(candidate);

  const validation = validateEolSnapshot(candidate);
  if (!validation.valid) {
    console.error('[refresh-eol] Snapshot validation failed:\n' + validation.errors.join('\n'));
    process.exit(1);
  }

  const backwardCheck = checkSnapshotDatesBackward(existing, candidate, 30, overrideNote);
  if (!backwardCheck.ok) {
    console.error(
      '[refresh-eol] Refusing refresh: EOL dates moved backwards by >30 days without --override-note:\n' +
        JSON.stringify(backwardCheck.regressions, null, 2),
    );
    process.exit(1);
  }

  if (dryRun) {
    console.log(`[refresh-eol] Dry-run valid: id=${candidate.id}, checksum=${candidate.checksum}`);
    return;
  }

  const outText = stableStringify(candidate, 2) + '\n';
  fs.writeFileSync(SNAPSHOT_PATH, outText, 'utf-8');
  if (fs.existsSync(path.dirname(DIST_SNAPSHOT_PATH))) {
    fs.writeFileSync(DIST_SNAPSHOT_PATH, outText, 'utf-8');
  }
  console.log(`[refresh-eol] Updated snapshot id=${candidate.id} checksum=${candidate.checksum}`);
}

main().catch((err) => {
  console.error('[refresh-eol] Fatal error:', err);
  process.exit(1);
});
