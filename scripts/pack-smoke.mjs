#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function copyDirRecursive(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, dstPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function getDirStats(dir) {
  let bytes = 0;
  let files = 0;
  const badFiles = [];
  if (!fs.existsSync(dir)) return { bytes, files, badFiles };
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = getDirStats(full);
      bytes += sub.bytes;
      files += sub.files;
      badFiles.push(...sub.badFiles);
    } else if (entry.isFile()) {
      files += 1;
      bytes += fs.statSync(full).size;
      if (
        entry.name.endsWith('.map') ||
        entry.name.endsWith('.pem') ||
        entry.name.endsWith('.key')
      ) {
        badFiles.push(full);
      }
    }
  }
  return { bytes, files, badFiles };
}

export function runPackSmoke() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-pack-smoke-'));
  try {
    const nmRoot = path.join(tmpDir, 'node_modules');
    fs.mkdirSync(nmRoot, { recursive: true });

    const packagesDir = path.join(REPO_ROOT, 'packages');
    let totalDistBytes = 0;
    let cliTargetPkgDir = '';

    for (const dir of fs.readdirSync(packagesDir, { withFileTypes: true })) {
      if (!dir.isDirectory()) continue;
      const pkgDir = path.join(packagesDir, dir.name);
      const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf-8'));
      if (!Array.isArray(pkg.files) || !pkg.files.includes('dist')) {
        throw new Error(`Package ${pkg.name} lacks "dist" in "files" whitelist`);
      }

      const targetPkgDir = path.join(nmRoot, ...pkg.name.split('/'));
      if (dir.name === 'cli') {
        cliTargetPkgDir = targetPkgDir;
      }
      fs.mkdirSync(targetPkgDir, { recursive: true });
      fs.copyFileSync(path.join(pkgDir, 'package.json'), path.join(targetPkgDir, 'package.json'));

      for (const entry of pkg.files) {
        if (entry === 'fixtures' || entry === 'test' || entry === 'src') {
          throw new Error(`Disallowed entry "${entry}" in files whitelist of ${pkg.name}`);
        }
        const srcEntry = path.join(pkgDir, entry);
        if (fs.existsSync(srcEntry)) {
          const dstEntry = path.join(targetPkgDir, entry);
          if (fs.statSync(srcEntry).isDirectory()) {
            copyDirRecursive(srcEntry, dstEntry);
          } else {
            fs.copyFileSync(srcEntry, dstEntry);
          }
        }
      }

      const distStats = getDirStats(path.join(targetPkgDir, 'dist'));
      if (distStats.badFiles.length > 0) {
        throw new Error(`Prohibited files packed in ${pkg.name}: ${distStats.badFiles.join(', ')}`);
      }
      totalDistBytes += distStats.bytes;
    }

    // Install budget check: packed workspace dist files must stay under 2 MB
    if (totalDistBytes > 2 * 1024 * 1024) {
      throw new Error(`Packed @rehan-shashi/timebomb dist size ${totalDistBytes} exceeds 2 MB budget`);
    }

    // Copy runtime externals (yaml, zod) into staged node_modules cleanly
    const pnpmStore = path.join(REPO_ROOT, 'node_modules', '.pnpm');
    for (const ext of ['yaml', 'zod']) {
      const match = fs.readdirSync(pnpmStore).find((d) => d.startsWith(`${ext}@`));
      if (!match) throw new Error(`Runtime dependency "${ext}" not found in pnpm store`);
      const extSrc = path.join(pnpmStore, match, 'node_modules', ext);
      copyDirRecursive(extSrc, path.join(nmRoot, ext));
    }

    // Write staged package.json at tmpDir root so Node resolves ESM identically to an install
    fs.writeFileSync(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'pack-smoke-consumer', private: true, type: 'module' }, null, 2),
      'utf-8',
    );

    if (!cliTargetPkgDir) {
      throw new Error('CLI package directory not found during pack smoke staging');
    }
    const cliBin = path.join(cliTargetPkgDir, 'dist', 'bin', 'timebomb.js');
    const cliCode = fs.readFileSync(cliBin, 'utf-8');
    if (!cliCode.startsWith('#!/usr/bin/env node')) {
      throw new Error('CLI binary is missing #!/usr/bin/env node shebang');
    }

    const versionOut = execFileSync(process.execPath, [cliBin, '--version'], {
      cwd: tmpDir,
      encoding: 'utf-8',
    });
    if (!versionOut.trim().startsWith('timebomb v')) {
      throw new Error(`Unexpected --version output: ${versionOut}`);
    }

    // Copy fixtures/cascade-basic (minus expected/) into two isolated target directories (DET-1 check)
    const targetRepoA = path.join(tmpDir, 'dir-alpha');
    const targetRepoB = path.join(tmpDir, 'nested', 'dir-beta');
    for (const targetRepo of [targetRepoA, targetRepoB]) {
      copyDirRecursive(path.join(REPO_ROOT, 'fixtures', 'cascade-basic'), targetRepo);
      fs.rmSync(path.join(targetRepo, 'expected'), { recursive: true, force: true });
    }

    const outReportA = path.join(tmpDir, 'out-report-a.json');
    const outReportB = path.join(tmpDir, 'out-report-b.json');

    for (const [targetRepo, outReport] of [
      [targetRepoA, outReportA],
      [targetRepoB, outReportB],
    ]) {
      execFileSync(
        process.execPath,
        [
          cliBin,
          'scan',
          targetRepo,
          '--now',
          '2026-12-10T00:00:00.000Z',
          '--repo-ref',
          'cascade-basic',
          '--format',
          'json',
          '-o',
          outReport,
        ],
        { cwd: tmpDir, encoding: 'utf-8' },
      );
    }

    const jsonA = fs.readFileSync(outReportA, 'utf-8');
    const jsonB = fs.readFileSync(outReportB, 'utf-8');
    if (jsonA !== jsonB) {
      throw new Error('Packed CLI scan output differed across directory names (DET-1 failure)');
    }

    const parsed = JSON.parse(jsonA);
    if (!parsed.findings?.some((f) => f.detectorId === 'TB-CERT-001')) {
      throw new Error('Packed CLI scan failed to detect expected TB-CERT-001 finding');
    }
    if (!parsed.impacts?.some((imp) => imp.hardReach >= 3)) {
      throw new Error('Packed CLI scan failed to compute downstream blast-radius reach');
    }

    return { totalDistBytes, versionOut: versionOut.trim() };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile)) {
  try {
    const res = runPackSmoke();
    console.log(`PACK_SMOKE_OK (distBytes=${res.totalDistBytes}, version=${res.versionOut})`);
  } catch (err) {
    console.error('[pack-smoke] FAILED:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
