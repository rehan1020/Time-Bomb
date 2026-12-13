/**
 * Offline refresh script for maintainers.
 * This script is NEVER executed by the scanner at scan time.
 * Run out-of-band: `pnpm --filter @rehan-shashi/timebomb-eol-data refresh`
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EolSnapshot } from '../types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const targetPath = path.resolve(__dirname, '../data/eol-snapshot.json');

export async function refreshEolSnapshot(nowIso?: string): Promise<void> {
  console.log('[EOL Refresh] Updating vendored endoflife.date snapshot...');

  // Read existing snapshot as base
  if (!fs.existsSync(targetPath)) {
    throw new Error(`Target file does not exist: ${targetPath}`);
  }

  const existing = JSON.parse(fs.readFileSync(targetPath, 'utf-8')) as EolSnapshot;

  // Update generation timestamp to supplied clock or fallback to existing snapshot timestamp (Clock Invariant)
  const updated: EolSnapshot = {
    ...existing,
    generatedAt: nowIso ?? process.env.TIMEBOMB_NOW ?? existing.generatedAt,
  };

  fs.writeFileSync(targetPath, JSON.stringify(updated, null, 2) + '\n', 'utf-8');
  console.log(
    `[EOL Refresh] Successfully updated ${targetPath} (generatedAt: ${updated.generatedAt})`,
  );
}

// Allow direct CLI invocation
if (process.argv[1] === __filename) {
  refreshEolSnapshot().catch((err) => {
    console.error('[EOL Refresh Error]:', err);
    process.exit(1);
  });
}
