#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const LICENSE_ALLOWLIST = new Set([
  'MIT',
  'ISC',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  '0BSD',
  'CC0-1.0',
  'BlueOak-1.0.0',
  'Python-2.0',
]);

export function isLicenseAllowed(licenseField) {
  if (!licenseField || typeof licenseField !== 'string') return false;
  const normalized = licenseField.trim();
  if (LICENSE_ALLOWLIST.has(normalized)) return true;
  // Support SPDX dual-licensing like "(MIT OR Apache-2.0)" or "MIT OR Apache-2.0"
  const cleaned = normalized.replace(/[()]/g, '');
  if (cleaned.includes(' OR ')) {
    const parts = cleaned.split(/\s+OR\s+/).map((p) => p.trim());
    return parts.some((p) => LICENSE_ALLOWLIST.has(p));
  }
  return false;
}

function collectFilesSorted(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  const entries = fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesSorted(full, base));
    } else if (entry.isFile()) {
      const rel = path.relative(base, full).replace(/\\/g, '/');
      const data = fs.readFileSync(full);
      const hash = crypto.createHash('sha256').update(data).digest('hex');
      results.push({ rel, hash, size: data.length, content: data });
    }
  }
  return results;
}

export function checkInstallScriptsPolicy() {
  const npmrcPath = path.join(REPO_ROOT, '.npmrc');
  if (!fs.existsSync(npmrcPath)) {
    throw new Error('Missing .npmrc enforcing ignore-scripts=true');
  }
  const npmrc = fs.readFileSync(npmrcPath, 'utf-8');
  if (!/^\s*ignore-scripts\s*=\s*true\s*$/m.test(npmrc)) {
    throw new Error('.npmrc must set ignore-scripts=true');
  }
}

export function checkLicenses() {
  const pnpmStoreDir = path.join(REPO_ROOT, 'node_modules', '.pnpm');
  const violations = [];
  const checked = [];

  if (fs.existsSync(pnpmStoreDir)) {
    const storeEntries = fs
      .readdirSync(pnpmStoreDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name !== 'node_modules')
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const storeEntry of storeEntries) {
      const nmDir = path.join(pnpmStoreDir, storeEntry.name, 'node_modules');
      if (!fs.existsSync(nmDir)) continue;
      for (const item of fs.readdirSync(nmDir, { withFileTypes: true })) {
        if (!item.isDirectory() && !item.isSymbolicLink()) continue;
        if (item.name.startsWith('@')) {
          const scopeDir = path.join(nmDir, item.name);
          for (const scoped of fs.readdirSync(scopeDir)) {
            const pkgJsonPath = path.join(scopeDir, scoped, 'package.json');
            if (!fs.existsSync(pkgJsonPath)) continue;
            const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf-8'));
            const lic = typeof pkg.license === 'string' ? pkg.license : pkg.license?.type;
            checked.push(`${pkg.name}@${pkg.version}: ${lic ?? 'UNKNOWN'}`);
            if (!isLicenseAllowed(lic)) {
              violations.push(`${pkg.name}@${pkg.version} has disallowed license: ${lic}`);
            }
          }
        } else {
          const pkgJsonPath = path.join(nmDir, item.name, 'package.json');
          if (!fs.existsSync(pkgJsonPath)) continue;
          const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf-8'));
          const lic = typeof pkg.license === 'string' ? pkg.license : pkg.license?.type;
          checked.push(`${pkg.name}@${pkg.version}: ${lic ?? 'UNKNOWN'}`);
          if (!isLicenseAllowed(lic)) {
            violations.push(`${pkg.name}@${pkg.version} has disallowed license: ${lic}`);
          }
        }
      }
    }
  }

  // Verify direct runtime external dependency allowlist matches inventory
  const allowedExternalRuntimeDeps = new Set(['yaml', 'zod']);
  const packagesDir = path.join(REPO_ROOT, 'packages');
  for (const dir of fs.readdirSync(packagesDir, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    const pkgPath = path.join(packagesDir, dir.name, 'package.json');
    if (!fs.existsSync(pkgPath)) continue;
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    for (const dep of Object.keys(pkg.dependencies ?? {})) {
      if (dep === '@rehan-shashi/timebomb' || dep.startsWith('@rehan-shashi/timebomb-')) continue;
      if (!allowedExternalRuntimeDeps.has(dep)) {
        violations.push(`Unregistered runtime dependency "${dep}" in ${pkg.name} (requires ADR)`);
      }
    }
  }

  if (violations.length > 0) {
    throw new Error(`Supply-chain license/dependency check failed:\n${violations.join('\n')}`);
  }
  return checked;
}

function copyDirSync(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDirSync(s, d);
    else if (entry.isFile()) fs.copyFileSync(s, d);
  }
}

export function checkReproducibleBuild() {
  const tscBin = path.join(REPO_ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
  if (!fs.existsSync(tscBin)) {
    throw new Error('TypeScript compiler not found at node_modules/typescript/bin/tsc');
  }

  const targetPackages = ['schema', 'core', 'redact', 'parsers'];
  const buildInIsolatedDir = (label) => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), `tb-repro-${label}-`));
    try {
      fs.copyFileSync(
        path.join(REPO_ROOT, 'tsconfig.base.json'),
        path.join(tmpRoot, 'tsconfig.base.json'),
      );
      fs.copyFileSync(path.join(REPO_ROOT, 'package.json'), path.join(tmpRoot, 'package.json'));
      fs.symlinkSync(
        path.join(REPO_ROOT, 'node_modules'),
        path.join(tmpRoot, 'node_modules'),
        'junction',
      );
      const pkgsDst = path.join(tmpRoot, 'packages');
      fs.mkdirSync(pkgsDst, { recursive: true });
      for (const p of targetPackages) {
        const srcPkg = path.join(REPO_ROOT, 'packages', p);
        const dstPkg = path.join(pkgsDst, p);
        fs.mkdirSync(dstPkg, { recursive: true });
        for (const f of ['package.json', 'tsconfig.json']) {
          if (fs.existsSync(path.join(srcPkg, f))) {
            fs.copyFileSync(path.join(srcPkg, f), path.join(dstPkg, f));
          }
        }
        const srcNm = path.join(srcPkg, 'node_modules');
        if (fs.existsSync(srcNm)) {
          const dstNm = path.join(dstPkg, 'node_modules');
          fs.mkdirSync(dstNm, { recursive: true });
          for (const entry of fs.readdirSync(srcNm, { withFileTypes: true })) {
            if (entry.name === '@timebomb') {
              const dstScope = path.join(dstNm, '@timebomb');
              fs.mkdirSync(dstScope, { recursive: true });
              for (const dep of fs.readdirSync(path.join(srcNm, '@timebomb'))) {
                const targetPkg = path.join(pkgsDst, dep);
                if (fs.existsSync(targetPkg)) {
                  fs.symlinkSync(targetPkg, path.join(dstScope, dep), 'junction');
                }
              }
            } else {
              fs.symlinkSync(
                path.join(srcNm, entry.name),
                path.join(dstNm, entry.name),
                'junction',
              );
            }
          }
        }
        copyDirSync(path.join(srcPkg, 'src'), path.join(dstPkg, 'src'));
      }
      execFileSync(
        process.execPath,
        [tscBin, '-b', '--force', ...targetPackages.map((p) => path.join(pkgsDst, p))],
        { cwd: tmpRoot, stdio: 'pipe' },
      );

      const map = new Map();
      for (const p of targetPackages) {
        const distDir = path.join(pkgsDst, p, 'dist');
        for (const f of collectFilesSorted(distDir)) {
          if (f.rel.endsWith('.map')) {
            throw new Error(`Unexpected source map in dist: packages/${p}/dist/${f.rel}`);
          }
          const text = f.content.toString('utf-8');
          if (
            text.includes(tmpRoot) ||
            text.includes(tmpRoot.replace(/\\/g, '/')) ||
            text.includes(REPO_ROOT) ||
            text.includes(REPO_ROOT.replace(/\\/g, '/'))
          ) {
            throw new Error(`Machine path leaked into packages/${p}/dist/${f.rel}`);
          }
          map.set(`${p}/${f.rel}`, f.hash);
        }
      }
      return map;
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  };

  const pass1 = buildInIsolatedDir('alpha');
  const pass2 = buildInIsolatedDir('beta');

  if (pass1.size !== pass2.size) {
    throw new Error(`Build 1 (${pass1.size}) vs Build 2 (${pass2.size}) file counts differ`);
  }
  for (const [key, h1] of pass1.entries()) {
    const h2 = pass2.get(key);
    if (h1 !== h2) {
      throw new Error(`Reproducible build mismatch for ${key}: ${h1} vs ${h2}`);
    }
  }
  return pass1.size;
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile)) {
  const args = process.argv.slice(2);
  try {
    checkInstallScriptsPolicy();
    const checked = checkLicenses();
    if (args.includes('--reproducible-build')) {
      const count = checkReproducibleBuild();
      console.log(
        `SUPPLY_CHAIN_OK (reproducible dist verified across ${count} files; ${checked.length} packages checked)`,
      );
    } else {
      console.log(`SUPPLY_CHAIN_OK (${checked.length} packages verified against allowlist)`);
    }
  } catch (err) {
    console.error('[check-supply-chain] FAILED:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
