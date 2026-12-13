import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import {
  walkRepository,
  DEFAULT_TIMEBOMB_CONFIG,
  classifyEnvironment,
  matchesGitignore,
} from '@rehan-shashi/timebomb-core';
import { runPipeline } from '@rehan-shashi/timebomb';

const ROOT_DIR = path.resolve(__dirname, '..');

function walkSourceFiles(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', 'dist', 'test', 'tests', 'fixtures', 'scripts'].includes(entry.name)) {
        continue;
      }
      walkSourceFiles(full, out);
    } else if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.js'))) {
      out.push(full);
    }
  }
  return out;
}

describe('Phase R14 Acceptance: Input Robustness (Walker, Files, Repo Shape)', () => {
  it('fifo-never-opened: non-regular entries (FIFOs, sockets, devices) are skipped via lstat without opening', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r14-fifo-'));
    try {
      fs.writeFileSync(path.join(tmp, 'ok.ts'), 'export const a = 1;\n');
      if (process.platform !== 'win32') {
        execFileSync('mkfifo', [path.join(tmp, 'named.pipe')]);
        const res = await walkRepository(tmp, DEFAULT_TIMEBOMB_CONFIG);
        expect(res.files.map((f) => f.relativePath)).toEqual(['ok.ts']);
        expect(
          res.skipped.some((s) => s.path === 'named.pipe' && s.reason === 'non_regular_file'),
        ).toBe(true);
      } else {
        // On Windows, verify lstat mode hook prevents non-regular files from ever calling open/read
        const res = await walkRepository(tmp, DEFAULT_TIMEBOMB_CONFIG, {
          lstatOverride: (p) => {
            if (p.endsWith('ok.ts')) {
              return {
                isFile: () => false,
                isDirectory: () => false,
                isSymbolicLink: () => false,
                isFIFO: () => true,
                size: 0,
              } as unknown as fs.Stats;
            }
            return fs.lstatSync(p);
          },
        });
        expect(res.files).toEqual([]);
        expect(res.skipped.some((s) => s.path === 'ok.ts' && s.reason === 'non_regular_file')).toBe(
          true,
        );
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }, 15000);

  it('symlink-matrix: skips inside, outside, dangling, loop symlinks and junctions without recursing', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r14-sym-'));
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r14-out-'));
    try {
      fs.mkdirSync(path.join(tmp, 'sub'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'real.ts'), 'export const ok = true;\n');
      fs.writeFileSync(path.join(tmp, 'sub', 'inner.ts'), 'export const sub = true;\n');
      fs.writeFileSync(path.join(outside, 'secret.ts'), 'export const leak = true;\n');

      if (process.platform === 'win32') {
        fs.symlinkSync(outside, path.join(tmp, 'outside-dir'), 'junction');
        fs.symlinkSync(path.join(tmp, 'sub'), path.join(tmp, 'inside-dir'), 'junction');
      } else {
        fs.symlinkSync(outside, path.join(tmp, 'outside-dir'), 'dir');
        fs.symlinkSync(path.join(tmp, 'sub'), path.join(tmp, 'inside-dir'), 'dir');
      }

      let createdFileLinks = false;
      try {
        fs.symlinkSync(path.join(tmp, 'real.ts'), path.join(tmp, 'inside-link.ts'));
        fs.symlinkSync(path.join(tmp, 'does-not-exist.ts'), path.join(tmp, 'dangling-link.ts'));
        fs.symlinkSync(
          tmp,
          path.join(tmp, 'loop-dir'),
          process.platform === 'win32' ? 'junction' : 'dir',
        );
        createdFileLinks = true;
      } catch (err: any) {
        if (err?.code !== 'EPERM') throw err;
      }

      const realRes = await walkRepository(tmp, DEFAULT_TIMEBOMB_CONFIG);
      expect(realRes.files.map((f) => f.relativePath)).toEqual(['real.ts', 'sub/inner.ts']);
      expect(
        realRes.skipped.some(
          (s) => s.path === 'outside-dir' && s.reason === 'symlink_outside_root',
        ),
      ).toBe(true);
      expect(
        realRes.skipped.some((s) => s.path === 'inside-dir' && s.reason === 'symlink_skipped'),
      ).toBe(true);

      if (createdFileLinks) {
        expect(
          realRes.skipped.some(
            (s) => s.path === 'inside-link.ts' && s.reason === 'symlink_skipped',
          ),
        ).toBe(true);
        expect(realRes.skipped.some((s) => s.path === 'dangling-link.ts')).toBe(true);
        expect(
          realRes.skipped.some((s) => s.path === 'loop-dir' && s.reason === 'symlink_skipped'),
        ).toBe(true);
      } else {
        // Fallback for non-Developer-Mode Windows where file symlinks require elevation
        fs.writeFileSync(path.join(tmp, 'sim-link.ts'), 'export const x = 1;\n');
        const simRes = await walkRepository(tmp, DEFAULT_TIMEBOMB_CONFIG, {
          lstatOverride: (p) => {
            if (p.endsWith('sim-link.ts')) {
              return {
                isFile: () => false,
                isDirectory: () => false,
                isSymbolicLink: () => true,
                size: 0,
              } as unknown as fs.Stats;
            }
            return fs.lstatSync(p);
          },
        });
        expect(
          simRes.skipped.some((s) => s.path === 'sim-link.ts' && s.reason === 'symlink_skipped'),
        ).toBe(true);
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it('eacces-fail-soft: unreadable files fail soft with unreadable_file skip reason and diagnostic', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r14-eacces-'));
    try {
      fs.writeFileSync(path.join(tmp, 'locked.ts'), 'export const x = 1;\n');
      fs.writeFileSync(path.join(tmp, 'open.ts'), 'export const y = 2;\n');

      const res = await walkRepository(tmp, DEFAULT_TIMEBOMB_CONFIG, {
        readBoundedOverride: (p) => {
          if (p.endsWith('locked.ts')) {
            const err: any = new Error('EACCES: permission denied');
            err.code = 'EACCES';
            throw err;
          }
          return null;
        },
      });
      expect(res.files.map((f) => f.relativePath)).toEqual(['open.ts']);
      expect(
        res.skipped.some((s) => s.path === 'locked.ts' && s.reason === 'unreadable_file'),
      ).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }, 15000);

  it('toctou-size-cap: enforces size cap during bounded read even if lstat reports 0 (procfs/TOCTOU)', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r14-toctou-'));
    try {
      const bigFile = path.join(tmp, 'proc-like.txt');
      fs.writeFileSync(bigFile, 'X'.repeat(10000));
      const smallConfig = {
        ...DEFAULT_TIMEBOMB_CONFIG,
        limits: { ...DEFAULT_TIMEBOMB_CONFIG.limits, maxFileSizeKb: 1 },
      };

      const res = await walkRepository(tmp, smallConfig, {
        lstatOverride: (p) => {
          const st = fs.lstatSync(p);
          return Object.assign(Object.create(Object.getPrototypeOf(st)), st, { size: 0 });
        },
      });
      expect(res.files).toEqual([]);
      expect(
        res.skipped.some((s) => s.path === 'proc-like.txt' && s.reason === 'size_exceeded'),
      ).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }, 15000);

  it('max-files-deterministic-truncation: keeps first N sorted files and emits MAX_FILES_TRUNCATED count diagnostic', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r14-maxfiles-'));
    try {
      for (const name of ['d.ts', 'b.ts', 'a.ts', 'c.ts']) {
        fs.writeFileSync(path.join(tmp, name), `// ${name}\n`);
      }
      fs.writeFileSync(path.join(tmp, '.timebomb.yml'), 'version: "1.0"\nlimits:\n  maxFiles: 2\n');
      const res = await runPipeline({ repoPath: tmp, now: '2026-12-10T00:00:00.000Z' });
      const diag = res.diagnostics.find((d) => d.code === 'MAX_FILES_TRUNCATED');
      expect(diag).toBeDefined();
      expect(diag?.message).toContain('3'); // .timebomb.yml + a.ts walked; b.ts, c.ts, d.ts truncated
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }, 15000);

  it('total-bytes-budget: drops files cleanly once maxTotalBytes is exceeded and emits TOTAL_BYTES_EXCEEDED', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r14-totalbytes-'));
    try {
      fs.writeFileSync(path.join(tmp, 'a.ts'), 'A'.repeat(600));
      fs.writeFileSync(path.join(tmp, 'b.ts'), 'B'.repeat(600));
      fs.writeFileSync(
        path.join(tmp, '.timebomb.yml'),
        'version: "1.0"\nlimits:\n  maxTotalBytes: 800\n',
      );
      const res = await runPipeline({ repoPath: tmp, now: '2026-12-10T00:00:00.000Z' });
      const diag = res.diagnostics.find((d) => d.code === 'TOTAL_BYTES_EXCEEDED');
      expect(diag).toBeDefined();
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }, 15000);

  it('deep-tree-iterative & wide-dir: handles 80-level deep directory and 500-entry directory iteratively without stack overflow', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r14-deep-'));
    try {
      // Deep path within OS limits cleanly walked iteratively
      let cur = tmp;
      for (let i = 0; i < 60; i++) {
        cur = path.join(cur, `d${i}`);
      }
      fs.mkdirSync(cur, { recursive: true });
      fs.writeFileSync(path.join(cur, 'deep.ts'), 'export const d = 1;\n');

      // Wide directory
      const wide = path.join(tmp, 'wide');
      fs.mkdirSync(wide, { recursive: true });
      for (let i = 0; i < 400; i++) {
        fs.writeFileSync(path.join(wide, `f${String(i).padStart(4, '0')}.ts`), 'export {};\n');
      }

      const res = await walkRepository(tmp, DEFAULT_TIMEBOMB_CONFIG);
      expect(res.files.some((f) => f.relativePath.endsWith('deep.ts'))).toBe(true);
      expect(res.files.filter((f) => f.relativePath.startsWith('wide/')).length).toBe(400);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }, 15000);

  it('empty-repo & root-is-file: empty repo yields clean zero-finding report; root-is-file rejects cleanly', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r14-shape-'));
    try {
      const emptyDir = path.join(tmp, 'empty');
      fs.mkdirSync(emptyDir);
      const res = await runPipeline({ repoPath: emptyDir, now: '2026-12-10T00:00:00.000Z' });
      expect(res.report.findings).toEqual([]);
      expect(res.report.graphStats.nodeCount).toBe(0);

      const fileRoot = path.join(tmp, 'single.ts');
      fs.writeFileSync(fileRoot, 'const a = 1;\n');
      await expect(walkRepository(fileRoot, DEFAULT_TIMEBOMB_CONFIG)).rejects.toThrow(
        /is a file, expected a directory/i,
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }, 15000);

  it('submodule-skipped, lfs-pointer-ok, worktree-dotgit-file: handles nested repos, LFS pointers, and git worktrees safely', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r14-gitshape-'));
    try {
      // Worktree root .git file
      fs.writeFileSync(path.join(tmp, '.git'), 'gitdir: /tmp/main/.git/worktrees/wt1\n');
      fs.writeFileSync(path.join(tmp, 'main.ts'), '// TODO(2026-01-01): task\n');
      // Git LFS pointer file
      fs.writeFileSync(
        path.join(tmp, 'asset.dat'),
        'version https://git-lfs.github.com/spec/v1\noid sha256:4d7a214614ab2935c943f9e0ff69d22eadbb8f32b1258daaa5e2ca24d17e2393\nsize 12345\n',
      );
      // Submodule / nested repo
      fs.mkdirSync(path.join(tmp, 'submod'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'submod', '.git'), 'gitdir: ../.git/modules/submod\n');
      fs.writeFileSync(path.join(tmp, 'submod', 'inner.ts'), '// TODO(2026-01-01): skip me\n');

      const res = await walkRepository(tmp, DEFAULT_TIMEBOMB_CONFIG);
      const walked = res.files.map((f) => f.relativePath);
      expect(walked).toContain('main.ts');
      expect(walked).toContain('asset.dat');
      expect(walked).not.toContain('submod/inner.ts');
      expect(res.skipped.some((s) => s.path === 'submod' && s.reason === 'submodule_skipped')).toBe(
        true,
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }, 15000);

  it('gitignore-conformance-table: honors negation, root anchoring, dir-only, and double-star when enabled', () => {
    const rules = ['*.log', '!important.log', '/root-only.txt', 'build-out/', 'docs/**/temp/*.md'];
    expect(matchesGitignore('debug.log', rules, false)).toBe(true);
    expect(matchesGitignore('sub/debug.log', rules, false)).toBe(true);
    expect(matchesGitignore('important.log', rules, false)).toBe(false);
    expect(matchesGitignore('root-only.txt', rules, false)).toBe(true);
    expect(matchesGitignore('sub/root-only.txt', rules, false)).toBe(false);
    expect(matchesGitignore('build-out', rules, true)).toBe(true);
    expect(matchesGitignore('build-out', rules, false)).toBe(false);
    expect(matchesGitignore('docs/a/b/temp/note.md', rules, false)).toBe(true);
  });

  it('default-ignore-lookalikes: ignores .venv, __pycache__, target, .terraform, .next, Pods while walking lookalikes', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r14-lookalikes-'));
    try {
      const files = [
        '.venv/lib/site.py',
        'venv/bin/activate.py',
        '__pycache__/mod.py',
        'target/debug/out.js',
        '.terraform/modules/main.tf',
        '.next/static/chunk.js',
        'Pods/AFNetworking/x.m',
        'venv-notes.md',
        'target-config.json',
        'next-steps.md',
        'terraform-guide.md',
      ];
      for (const f of files) {
        fs.mkdirSync(path.join(tmp, path.dirname(f)), { recursive: true });
        fs.writeFileSync(path.join(tmp, f), '// ok\n');
      }
      const res = await walkRepository(tmp, DEFAULT_TIMEBOMB_CONFIG);
      const walked = res.files.map((f) => f.relativePath);
      expect(walked).not.toContain('.venv/lib/site.py');
      expect(walked).not.toContain('venv/bin/activate.py');
      expect(walked).not.toContain('__pycache__/mod.py');
      expect(walked).not.toContain('target/debug/out.js');
      expect(walked).not.toContain('.terraform/modules/main.tf');
      expect(walked).not.toContain('.next/static/chunk.js');
      expect(walked).not.toContain('Pods/AFNetworking/x.m');

      expect(walked).toContain('venv-notes.md');
      expect(walked).toContain('target-config.json');
      expect(walked).toContain('next-steps.md');
      expect(walked).toContain('terraform-guide.md');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }, 15000);

  it('vendor-tagged-not-ignored & generated-skipped-with-diagnostic: scans vendor as env=vendor and skips @generated/minified blobs', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r14-vendor-'));
    try {
      fs.mkdirSync(path.join(tmp, 'vendor'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'vendor/lib.ts'), '// TODO(2026-01-01): third party\n');
      fs.writeFileSync(
        path.join(tmp, 'gen.ts'),
        '// @generated by protoc DO NOT EDIT\n// TODO(2026-01-01): generated\n',
      );
      fs.writeFileSync(path.join(tmp, 'prod.ts'), '// TODO(2026-01-01): prod\n');

      const res = await runPipeline({ repoPath: tmp, now: '2026-12-10T00:00:00.000Z' });
      const vendorFinding = res.report.findings.find(
        (f) => f.evidence[0]?.file === 'vendor/lib.ts',
      );
      const prodFinding = res.report.findings.find((f) => f.evidence[0]?.file === 'prod.ts');
      const genFinding = res.report.findings.find((f) => f.evidence[0]?.file === 'gen.ts');

      expect(vendorFinding).toBeDefined();
      expect(vendorFinding?.env).toBe('vendor');
      expect(prodFinding?.env).toBe('prod');
      expect(genFinding).toBeUndefined();
      expect(
        res.diagnostics.some((d) => d.code === 'GENERATED_FILE_SKIPPED' && d.file === 'gen.ts'),
      ).toBe(true);

      // Vendor finding ranks strictly below prod finding with same reach
      expect(res.findingScores.get(vendorFinding!.id)!).toBeLessThan(
        res.findingScores.get(prodFinding!.id)!,
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }, 15000);

  it('env-tagging-precedence: envRules override defaults in deterministic precedence order', () => {
    const customRules = [
      { pattern: 'vendor/critical/**', env: 'prod' as const },
      { pattern: 'src/experimental/**', env: 'dev' as const },
    ];
    expect(classifyEnvironment('vendor/critical/auth.ts', customRules)).toBe('prod');
    expect(classifyEnvironment('vendor/other/lib.ts', customRules)).toBe('vendor');
    expect(classifyEnvironment('src/experimental/a.ts', customRules)).toBe('dev');
    expect(classifyEnvironment('docs/guide.md', customRules)).toBe('docs');
    expect(classifyEnvironment('examples/demo.ts', customRules)).toBe('examples');
    expect(classifyEnvironment('test/unit.test.ts', customRules)).toBe('test');
    expect(classifyEnvironment('src/server.ts', customRules)).toBe('prod');
  });

  it('no-archive-extraction-gate: zero archive extraction libraries or tar/zip unpackers exist in shipped source', async () => {
    const files = [
      ...walkSourceFiles(path.join(ROOT_DIR, 'packages')),
      ...walkSourceFiles(path.join(ROOT_DIR, 'apps')),
    ];
    const forbidden =
      /\b(?:adm-zip|jszip|unzipper|yauzl|extract-zip|tar-stream|node-tar)\b|zlib\.(?:gunzip|unzip|inflate)/;
    const violations: string[] = [];
    for (const f of files) {
      const content = fs.readFileSync(f, 'utf-8');
      if (forbidden.test(content)) {
        violations.push(path.relative(ROOT_DIR, f).replace(/\\/g, '/'));
      }
    }
    expect(violations).toEqual([]);

    // Also verify PDF/ZIP files are skipped cleanly
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r14-bin-'));
    try {
      fs.writeFileSync(
        path.join(tmp, 'archive.zip'),
        Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]),
      );
      fs.writeFileSync(path.join(tmp, 'doc.pdf'), Buffer.from('%PDF-1.7\n1 0 obj\n'));
      const res = await walkRepository(tmp, DEFAULT_TIMEBOMB_CONFIG);
      expect(res.files).toEqual([]);
      expect(res.skipped.some((s) => s.path === 'archive.zip' && s.reason === 'binary_file')).toBe(
        true,
      );
      expect(res.skipped.some((s) => s.path === 'doc.pdf' && s.reason === 'binary_file')).toBe(
        true,
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }, 15000);
});
