#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else if (entry.isFile()) fs.copyFileSync(s, d);
  }
}

const MUTANTS = [
  {
    id: 'redact-disable-private-key-scrubber',
    targetFile: 'packages/redact/src/index.ts',
    search: "'[REDACTED:PRIVATE_KEY]'",
    replace: "'EXPOSED_KEY_BODY'",
    testFile: 'packages/redact/test/redact.test.ts',
  },
  {
    id: 'graph-include-origin-in-reach',
    targetFile: 'packages/graph/src/propagate.ts',
    search: 'hardReach: hardNodes.size,',
    replace: 'hardReach: hardNodes.size + 1,',
    testFile: 'packages/graph/test/graph.test.ts',
  },
  {
    id: 'scoring-double-count-urgency',
    targetFile: 'packages/scoring/src/rank.ts',
    search:
      'BigInt(reachHundredths) * BigInt(criticalityHundredths) * BigInt(failureModeHundredths);',
    replace:
      'BigInt(reachHundredths) * BigInt(criticalityHundredths) * BigInt(failureModeHundredths) * BigInt(urgencyHundredths);',
    testFile: 'packages/scoring/test/scoring-semantics.test.ts',
  },
];

export function runMutationSanity() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-mutation-'));
  const vitestBin = path.join(REPO_ROOT, 'node_modules', 'vitest', 'vitest.mjs');
  if (!fs.existsSync(vitestBin)) {
    throw new Error('vitest entrypoint not found in node_modules');
  }

  try {
    // Stage an isolated sandbox pointing @timebomb/* aliases to tmpRoot/packages/*/src
    fs.copyFileSync(path.join(REPO_ROOT, 'package.json'), path.join(tmpRoot, 'package.json'));
    fs.copyFileSync(
      path.join(REPO_ROOT, 'tsconfig.base.json'),
      path.join(tmpRoot, 'tsconfig.base.json'),
    );
    fs.copyFileSync(
      path.join(REPO_ROOT, 'vitest.config.ts'),
      path.join(tmpRoot, 'vitest.config.ts'),
    );
    fs.symlinkSync(
      path.join(REPO_ROOT, 'node_modules'),
      path.join(tmpRoot, 'node_modules'),
      'junction',
    );

    fs.mkdirSync(path.join(tmpRoot, 'test'), { recursive: true });
    fs.copyFileSync(
      path.join(REPO_ROOT, 'test', 'network-guard.ts'),
      path.join(tmpRoot, 'test', 'network-guard.ts'),
    );

    const pkgsDir = path.join(tmpRoot, 'packages');
    fs.mkdirSync(pkgsDir, { recursive: true });
    for (const dir of fs.readdirSync(path.join(REPO_ROOT, 'packages'), { withFileTypes: true })) {
      if (!dir.isDirectory()) continue;
      if (dir.name === 'redact' || dir.name === 'graph' || dir.name === 'scoring') {
        const srcPkg = path.join(REPO_ROOT, 'packages', dir.name);
        const dstPkg = path.join(pkgsDir, dir.name);
        fs.mkdirSync(dstPkg, { recursive: true });
        for (const f of ['package.json', 'tsconfig.json']) {
          fs.copyFileSync(path.join(srcPkg, f), path.join(dstPkg, f));
        }
        copyDir(path.join(srcPkg, 'src'), path.join(dstPkg, 'src'));
        copyDir(path.join(srcPkg, 'test'), path.join(dstPkg, 'test'));
      } else {
        fs.symlinkSync(
          path.join(REPO_ROOT, 'packages', dir.name),
          path.join(pkgsDir, dir.name),
          'junction',
        );
      }
    }

    const killed = [];
    for (const m of MUTANTS) {
      const targetPath = path.join(tmpRoot, m.targetFile);
      const original = fs.readFileSync(targetPath, 'utf-8');
      if (!original.includes(m.search)) {
        throw new Error(`Mutant ${m.id}: target snippet not found in ${m.targetFile}`);
      }
      const mutated = original.replace(m.search, m.replace);
      fs.writeFileSync(targetPath, mutated, 'utf-8');
      try {
        const res = spawnSync(process.execPath, [vitestBin, 'run', m.testFile], {
          cwd: tmpRoot,
          encoding: 'utf-8',
          timeout: 20000,
        });
        if (res.status === 0) {
          throw new Error(
            `SURVIVED MUTANT ${m.id}: ${m.testFile} still passed after mutating ${m.targetFile}!`,
          );
        }
        killed.push(m.id);
      } finally {
        fs.writeFileSync(targetPath, original, 'utf-8');
      }
    }
    return killed;
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile)) {
  try {
    const killed = runMutationSanity();
    console.log(
      `MUTATION_SANITY_OK (${killed.length}/${killed.length} mutants killed: ${killed.join(', ')})`,
    );
  } catch (err) {
    console.error('[mutation-sanity] FAILED:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
