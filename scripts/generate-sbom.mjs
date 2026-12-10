#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stableStringify, compareCodepoints } from '../packages/schema/dist/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function hashUuidDeterministic(seed) {
  const hex = crypto.createHash('sha256').update(seed).digest('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function generateSbom(options = {}) {
  const now = options.now ?? '2026-12-10T00:00:00.000Z';
  const rootPkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf-8'));

  const components = [];
  const packagesDir = path.join(REPO_ROOT, 'packages');
  const pkgDirs = fs
    .readdirSync(packagesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort(compareCodepoints);

  for (const dir of pkgDirs) {
    const pkgPath = path.join(packagesDir, dir, 'package.json');
    if (!fs.existsSync(pkgPath)) continue;
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    components.push({
      type: 'library',
      name: pkg.name,
      version: pkg.version,
      purl: `pkg:npm/${encodeURIComponent(pkg.name)}@${pkg.version}`,
      licenses: [{ license: { id: pkg.license ?? 'MIT' } }],
    });
  }

  // External production runtime dependencies from lockfile / node_modules
  const runtimeExternals = ['yaml', 'zod'];
  for (const extName of runtimeExternals.sort(compareCodepoints)) {
    // Locate installed package version deterministically from pnpm store
    const pnpmStore = path.join(REPO_ROOT, 'node_modules', '.pnpm');
    let version = 'unknown';
    let license = 'UNKNOWN';
    if (fs.existsSync(pnpmStore)) {
      const matchDir = fs
        .readdirSync(pnpmStore)
        .filter((d) => d.startsWith(`${extName}@`))
        .sort(compareCodepoints)[0];
      if (matchDir) {
        const extPkgPath = path.join(pnpmStore, matchDir, 'node_modules', extName, 'package.json');
        if (fs.existsSync(extPkgPath)) {
          const extPkg = JSON.parse(fs.readFileSync(extPkgPath, 'utf-8'));
          version = extPkg.version ?? version;
          license =
            typeof extPkg.license === 'string' ? extPkg.license : (extPkg.license?.type ?? license);
        }
      }
    }
    components.push({
      type: 'library',
      name: extName,
      version,
      purl: `pkg:npm/${encodeURIComponent(extName)}@${version}`,
      licenses: [{ license: { id: license } }],
    });
  }

  components.sort((a, b) => compareCodepoints(a.name, b.name));

  const serialSeed = `${rootPkg.name}:${rootPkg.version}:${now}:${components.map((c) => `${c.name}@${c.version}`).join(',')}`;

  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    serialNumber: `urn:uuid:${hashUuidDeterministic(serialSeed)}`,
    version: 1,
    metadata: {
      timestamp: now,
      component: {
        type: 'application',
        name: 'timebomb',
        version: rootPkg.version,
        licenses: [{ license: { id: 'MIT' } }],
      },
    },
    components,
  };
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile)) {
  const args = process.argv.slice(2);
  let out = '';
  let now = '2026-12-10T00:00:00.000Z';
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out' && args[i + 1]) out = args[++i];
    else if (args[i] === '--now' && args[i + 1]) now = args[++i];
  }
  const sbom = generateSbom({ now });
  const json = stableStringify(sbom, 2) + '\n';
  if (out) {
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    fs.writeFileSync(path.resolve(out), json, 'utf-8');
    console.log(`SBOM written to ${out} (${sbom.components.length} components)`);
  } else {
    process.stdout.write(json);
  }
}
