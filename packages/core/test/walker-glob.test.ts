import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { walkRepository } from '../src/walker.js';
import { DEFAULT_TIMEBOMB_CONFIG, TimebombConfig } from '../src/config.js';

/**
 * Phase R2: Walker glob tests.
 *
 * F1 (confirmed): isIgnored() uses substring includes() after stripping "**\/" and "\/**".
 * This causes:
 *   - "**\/.git\/**" matches ".github/..." paths (false positive)
 *   - "**\/build\/**" matches any path containing "build" (false positive)
 *   - "**\/dist\/**" matches any path containing "dist" (false positive)
 *   - "**\/*.min.js" never matches (false negative)
 *   - "**\/*.bundle.js" never matches (false negative)
 */

function createFixtureTree(base: string, files: string[]): void {
  for (const f of files) {
    const full = path.join(base, f);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, `// ${f}\n`, 'utf-8');
  }
}

describe('Walker Glob Matching (Phase R2)', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-walker-glob-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('ignore-github-not-skipped: .github/workflows/ci.yml is walked under default config', async () => {
    createFixtureTree(tmpDir, [
      '.github/workflows/ci.yml',
      '.github/dependabot.yml',
      'src/index.ts',
    ]);

    const result = await walkRepository(tmpDir, DEFAULT_TIMEBOMB_CONFIG);
    const walked = result.files.map((f) => f.relativePath);

    expect(walked).toContain('.github/workflows/ci.yml');
    expect(walked).toContain('.github/dependabot.yml');

    // .github files should NOT appear in skipped-as-ignored
    const skippedIgnored = result.skipped.filter((s) => s.reason === 'ignored').map((s) => s.path);
    expect(skippedIgnored.filter((p) => p.startsWith('.github'))).toEqual([]);
  });

  it('ignore-lookalikes: distribution/, rebuild/, scripts/build-image.sh, not-dist/file.js, build-utils.ts, .github/workflows/ci.yml are walked; dist/, build/, node_modules/, .git/ are skipped', async () => {
    createFixtureTree(tmpDir, [
      'distribution/x.ts',
      'rebuild/x.ts',
      'scripts/build-image.sh',
      'not-dist/file.js',
      'build-utils.ts',
      '.github/workflows/ci.yml',
      'dist/x.js',
      'packages/a/build/y.js',
      'node_modules/z/index.js',
    ]);
    // .git is a special dir — create a file in it
    const gitDir = path.join(tmpDir, '.git');
    fs.mkdirSync(gitDir, { recursive: true });
    fs.writeFileSync(path.join(gitDir, 'config'), '# git config\n', 'utf-8');

    const result = await walkRepository(tmpDir, DEFAULT_TIMEBOMB_CONFIG);
    const walked = result.files.map((f) => f.relativePath);

    // These MUST be walked (not false-positive ignored)
    expect(walked).toContain('distribution/x.ts');
    expect(walked).toContain('rebuild/x.ts');
    expect(walked).toContain('scripts/build-image.sh');
    expect(walked).toContain('not-dist/file.js');
    expect(walked).toContain('build-utils.ts');
    expect(walked).toContain('.github/workflows/ci.yml');

    // These MUST be ignored
    expect(walked).not.toContain('dist/x.js');
    expect(walked).not.toContain('packages/a/build/y.js');
    expect(walked).not.toContain('node_modules/z/index.js');
    expect(walked).not.toContain('.git/config');
  });

  it('ignore-min-js: a.min.js and b.bundle.js are skipped at any directory depth', async () => {
    createFixtureTree(tmpDir, [
      'vendor/a.min.js',
      'deep/nested/path/b.bundle.js',
      'c.min.js',
      'lib/d.bundle.js',
      'src/normal.js',
      'src/minifier.js', // should NOT match *.min.js
    ]);

    const result = await walkRepository(tmpDir, DEFAULT_TIMEBOMB_CONFIG);
    const walked = result.files.map((f) => f.relativePath);

    // Minified / bundled files must be ignored
    expect(walked).not.toContain('vendor/a.min.js');
    expect(walked).not.toContain('deep/nested/path/b.bundle.js');
    expect(walked).not.toContain('c.min.js');
    expect(walked).not.toContain('lib/d.bundle.js');

    // Normal .js must still be walked
    expect(walked).toContain('src/normal.js');
    expect(walked).toContain('src/minifier.js');
  });

  it('walker-adversarial: pathological glob patterns and deep trees complete within time cap', async () => {
    // Create a 10-level deep tree
    const deepPath = Array.from({ length: 10 }, (_, i) => `d${i}`).join('/');
    createFixtureTree(tmpDir, [`${deepPath}/leaf.ts`, 'top.ts']);

    // Additional adversarial patterns in user config
    const config: TimebombConfig = {
      ...DEFAULT_TIMEBOMB_CONFIG,
      ignore: [
        ...DEFAULT_TIMEBOMB_CONFIG.ignore,
        '**/a/**/b/**/c/**',
        '**/*.test.tmp',
        '**/[temp]/**',
        '**/really-specific-name/**',
      ],
    };

    const start = performance.now();
    const result = await walkRepository(tmpDir, config);
    const elapsed = performance.now() - start;

    // Must complete in under 5 seconds
    expect(elapsed).toBeLessThan(5000);
    expect(result.files.map((f) => f.relativePath)).toContain(`${deepPath}/leaf.ts`);
    expect(result.files.map((f) => f.relativePath)).toContain('top.ts');
  });

  it('ci-walker-integration: real walker walks a fixture containing .github/workflows/ci.yml', async () => {
    createFixtureTree(tmpDir, [
      '.github/workflows/ci.yml',
      '.github/workflows/release.yml',
      'Dockerfile',
      'docker-compose.yml',
      'src/index.ts',
      'package.json',
    ]);

    // Write actual GHA-like content into ci.yml
    fs.writeFileSync(
      path.join(tmpDir, '.github/workflows/ci.yml'),
      `name: CI
on: [push]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v3
`,
      'utf-8',
    );

    const result = await walkRepository(tmpDir, DEFAULT_TIMEBOMB_CONFIG);
    const walked = result.files.map((f) => f.relativePath);

    expect(walked).toContain('.github/workflows/ci.yml');
    expect(walked).toContain('.github/workflows/release.yml');

    // The file content must be readable
    const ciFile = result.files.find((f) => f.relativePath === '.github/workflows/ci.yml');
    expect(ciFile).toBeDefined();
    expect(ciFile!.content).toContain('actions/checkout');
  });

  it('glob-edge-cases: patterns with single * only match within a segment', async () => {
    createFixtureTree(tmpDir, ['src/foo.test.ts', 'src/bar.spec.ts', 'src/baz.ts']);

    const config: TimebombConfig = {
      ...DEFAULT_TIMEBOMB_CONFIG,
      ignore: [...DEFAULT_TIMEBOMB_CONFIG.ignore, '**/*.test.ts'],
    };

    const result = await walkRepository(tmpDir, config);
    const walked = result.files.map((f) => f.relativePath);

    expect(walked).not.toContain('src/foo.test.ts');
    expect(walked).toContain('src/bar.spec.ts');
    expect(walked).toContain('src/baz.ts');
  });

  it('ignore applies to directories: entire subtree under ignored dir is not traversed', async () => {
    createFixtureTree(tmpDir, [
      'node_modules/pkg/index.js',
      'node_modules/pkg/lib/util.js',
      'src/app.ts',
    ]);

    const result = await walkRepository(tmpDir, DEFAULT_TIMEBOMB_CONFIG);
    const walked = result.files.map((f) => f.relativePath);

    expect(walked).toContain('src/app.ts');
    expect(walked).not.toContain('node_modules/pkg/index.js');
    expect(walked).not.toContain('node_modules/pkg/lib/util.js');
  });
});
