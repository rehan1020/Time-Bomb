import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const REPO_ROOT = path.resolve(__dirname, '..');
const SCRIPT_PATH = path.join(REPO_ROOT, 'scripts/release-notes.mjs');

function initScratchGitRepo(pkgVersion = '0.1.0'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-relnotes-'));
  const git = (args: string[], envExtra: Record<string, string> = {}) =>
    execFileSync('git', args, {
      cwd: dir,
      encoding: 'utf-8',
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'rehan1020',
        GIT_AUTHOR_EMAIL: 'private-author@example.com',
        GIT_COMMITTER_NAME: 'rehan1020',
        GIT_COMMITTER_EMAIL: 'private-author@example.com',
        ...envExtra,
      },
    });

  git(['init', '-b', 'main']);
  git(['config', 'user.name', 'rehan1020']);
  git(['config', 'user.email', 'private-author@example.com']);
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'timebomb-monorepo', version: pkgVersion, private: true }, null, 2) +
      '\n',
  );
  fs.mkdirSync(path.join(dir, 'packages/cli'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'packages/cli/package.json'),
    JSON.stringify({ name: '@rehan-shashi/timebomb', version: pkgVersion }, null, 2) + '\n',
  );
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'docs/schema-changes.md'),
    '# Schema Change Log\n\n## Version 1.7.0\n- Additive Changes\n',
  );
  fs.writeFileSync(
    path.join(dir, 'docs/limitations.md'),
    '# Limitations\n\n- Line-based heuristic parsing (ADR 001).\n- Terraform unsupported.\n',
  );
  fs.writeFileSync(
    path.join(dir, 'docs/risk-register.md'),
    '# Risk Register\n\n| ID | Risk | Status | Test | Owner |\n| --- | --- | --- | --- | --- |\n| RISK-PORT-02 | Cross-OS CI run | open | ci | HUMAN |\n',
  );
  return dir;
}

function commitSynthetic(
  dir: string,
  msg: string,
  relFile: string,
  content: string,
  dateIso: string,
  author = 'rehan1020 <secret@proton.me>',
) {
  const full = path.join(dir, relFile);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  execFileSync('git', ['add', '.'], { cwd: dir });
  const m = author.match(/^([^<]+)<([^>]+)>$/);
  const name = (m ? m[1] : author).trim();
  const email = (m ? m[2] : 'noreply@example.com').trim();
  execFileSync(
    'git',
    ['commit', '--allow-empty', '-m', msg],
    {
      cwd: dir,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: name,
        GIT_AUTHOR_EMAIL: email,
        GIT_COMMITTER_NAME: name,
        GIT_COMMITTER_EMAIL: email,
        GIT_AUTHOR_DATE: dateIso,
        GIT_COMMITTER_DATE: dateIso,
      },
    },
    20000,
  );
}

describe('Release Notes Generator, CHANGELOG & Human Checklist Tests', () => {
  it('release-notes-deterministic: two invocations produce byte-identical Markdown and release body', () => {
    expect(fs.existsSync(SCRIPT_PATH)).toBe(true);
    const isShallow =
      execFileSync('git', ['rev-parse', '--is-shallow-repository'], {
        cwd: REPO_ROOT,
        encoding: 'utf-8',
      }).trim() === 'true';

    let targetRepo = REPO_ROOT;
    let scratchDir: string | null = null;
    if (isShallow) {
      scratchDir = initScratchGitRepo('0.1.0');
      commitSynthetic(
        scratchDir,
        'feat(cli): initial scan',
        'a.ts',
        'export const a = 1;\n',
        '2026-12-01T00:00:00Z',
      );
      commitSynthetic(
        scratchDir,
        'fix(core): harden clock',
        'b.ts',
        'export const b = 2;\n',
        '2026-12-02T00:00:00Z',
      );
      targetRepo = scratchDir;
    }

    try {
      const out1 = execFileSync(
        process.execPath,
        [
          SCRIPT_PATH,
          '--repo',
          targetRepo,
          '--version',
          '0.1.0',
          '--date',
          '2026-12-11',
          '--stdout',
        ],
        { cwd: REPO_ROOT, encoding: 'utf-8', maxBuffer: 10 * 1024 * 1024 },
      );
      const out2 = execFileSync(
        process.execPath,
        [
          SCRIPT_PATH,
          '--repo',
          targetRepo,
          '--version',
          '0.1.0',
          '--date',
          '2026-12-11',
          '--stdout',
        ],
        { cwd: REPO_ROOT, encoding: 'utf-8', maxBuffer: 10 * 1024 * 1024 },
      );
      expect(out1).toBe(out2);
      expect(out1.length).toBeGreaterThan(200);
      expect(out1.length).toBeLessThanOrEqual(125000);
    } finally {
      if (scratchDir) fs.rmSync(scratchDir, { recursive: true, force: true });
    }
  }, 20000);

  it('release-notes-every-bullet-has-ref: every change bullet references (#PR) or (<short-sha>)', () => {
    expect(fs.existsSync(SCRIPT_PATH)).toBe(true);
    const body = fs.readFileSync(path.join(REPO_ROOT, 'docs/releases/0.1.0.md'), 'utf-8');
    const secMatch = body.match(/### Added[\s\S]*?(?=\n### Output Changes|\n## |$)/);
    expect(secMatch).toBeTruthy();
    const bullets = secMatch![0].split(/\r?\n/).filter((l) => l.trim().startsWith('- '));
    expect(bullets.length).toBeGreaterThan(0);
    for (const b of bullets) {
      expect(b, `Bullet missing (#PR) or (<sha>) ref: ${b}`).toMatch(
        /\((?:#\d+|[0-9a-f]{7,12})\)\s*$/,
      );
    }
  }, 20000);

  it('release-notes-breaking-extracted: extracts ! markers and BREAKING CHANGE footers into Breaking Changes section', () => {
    expect(fs.existsSync(SCRIPT_PATH)).toBe(true);
    const dir = initScratchGitRepo('0.2.0');
    try {
      commitSynthetic(dir, 'chore: initial', 'README.md', 'v1', '2026-12-01T00:00:00Z');
      execFileSync('git', ['tag', 'v0.1.0'], { cwd: dir });
      commitSynthetic(
        dir,
        'feat(cli)!: rename flag\n\nBREAKING CHANGE: --out replaced by --output.',
        'a.ts',
        'export const a = 1;\n',
        '2026-12-02T00:00:00Z',
      );
      const out = execFileSync(
        process.execPath,
        [
          SCRIPT_PATH,
          '--repo',
          dir,
          '--version',
          '0.2.0',
          '--from',
          'v0.1.0',
          '--date',
          '2026-12-03',
          '--stdout',
        ],
        { cwd: REPO_ROOT, encoding: 'utf-8' },
      );
      expect(out).toContain('Breaking Changes');
      expect(out).toContain('--out replaced by --output');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 20000);

  it('release-notes-schema-diff-included: includes schema compatibility range from docs/schema-changes.md', () => {
    expect(fs.existsSync(SCRIPT_PATH)).toBe(true);
    const body = fs.readFileSync(path.join(REPO_ROOT, 'docs/releases/0.1.0.md'), 'utf-8');
    expect(body).toContain('1.7.0');
    expect(body).toContain('1.0.0');
    expect(body).toContain('docs/schema-changes.md');
  }, 20000);

  it('release-notes-rule-registry-diff: lists detector registry state, tiers, confidence, and never-reuse assertion', () => {
    expect(fs.existsSync(SCRIPT_PATH)).toBe(true);
    const body = fs.readFileSync(path.join(REPO_ROOT, 'docs/releases/0.1.0.md'), 'utf-8');
    expect(body).toContain('TB-CERT-001');
    expect(body).toContain('TB-EOL-001');
    expect(body).toContain('TB-WAIVER-EXPIRED');
    expect(body).toMatch(/rule IDs.*never reused|never reused/i);
  }, 20000);

  it('release-notes-cli-flag-diff: includes CLI command/flag contract and exit code summary in Contract Changes', () => {
    expect(fs.existsSync(SCRIPT_PATH)).toBe(true);
    const body = fs.readFileSync(path.join(REPO_ROOT, 'docs/releases/0.1.0.md'), 'utf-8');
    expect(body).toContain('COMPAT-1');
    expect(body).toContain('exit');
    expect(body).toContain('--now');
  }, 20000);

  it('release-notes-golden-changes-listed: lists golden diffs explicitly as "report output changed:"', () => {
    expect(fs.existsSync(SCRIPT_PATH)).toBe(true);
    const dir = initScratchGitRepo('0.2.0');
    try {
      commitSynthetic(dir, 'chore: init', 'README.md', 'v1', '2026-12-01T00:00:00Z');
      execFileSync('git', ['tag', 'v0.1.0'], { cwd: dir });
      commitSynthetic(
        dir,
        'fix(report): update table formatting\n\n## Golden changes\nRemoved double-bold markdown formatting in tables.',
        'fixtures/cascade-basic/expected/report.md',
        '# Report\n',
        '2026-12-02T00:00:00Z',
      );
      const out = execFileSync(
        process.execPath,
        [
          SCRIPT_PATH,
          '--repo',
          dir,
          '--version',
          '0.2.0',
          '--from',
          'v0.1.0',
          '--date',
          '2026-12-03',
          '--stdout',
        ],
        { cwd: REPO_ROOT, encoding: 'utf-8' },
      );
      expect(out).toContain('report output changed:');
      expect(out).toContain('Removed double-bold markdown formatting in tables.');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 20000);

  it('release-notes-revert-collapsed: collapses reverted commits out of notes and exits non-zero when empty release remains', () => {
    expect(fs.existsSync(SCRIPT_PATH)).toBe(true);
    const dir = initScratchGitRepo('0.2.0');
    try {
      commitSynthetic(dir, 'chore: init', 'README.md', 'v1', '2026-12-01T00:00:00Z');
      execFileSync('git', ['tag', 'v0.1.0'], { cwd: dir });
      commitSynthetic(dir, 'feat(cli): add foo', 'foo.ts', '1', '2026-12-02T00:00:00Z');
      commitSynthetic(dir, 'Revert "feat(cli): add foo"', 'foo.ts', '0', '2026-12-03T00:00:00Z');

      const res = spawnSync(
        process.execPath,
        [
          SCRIPT_PATH,
          '--repo',
          dir,
          '--version',
          '0.2.0',
          '--from',
          'v0.1.0',
          '--date',
          '2026-12-04',
          '--stdout',
        ],
        { cwd: REPO_ROOT, encoding: 'utf-8' },
      );
      expect(res.status).not.toBe(0);
      expect(res.stderr + res.stdout).toMatch(/empty release|no user-visible changes/i);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 20000);

  it('release-notes-nonconforming-commit-diagnostic: routes non-conventional commits to Other and emits stderr diagnostic', () => {
    expect(fs.existsSync(SCRIPT_PATH)).toBe(true);
    const dir = initScratchGitRepo('0.2.0');
    try {
      commitSynthetic(dir, 'chore: init', 'README.md', 'v1', '2026-12-01T00:00:00Z');
      execFileSync('git', ['tag', 'v0.1.0'], { cwd: dir });
      commitSynthetic(dir, 'wip quick patch (#42)', 'x.ts', '1', '2026-12-02T00:00:00Z');
      const res = spawnSync(
        process.execPath,
        [
          SCRIPT_PATH,
          '--repo',
          dir,
          '--version',
          '0.2.0',
          '--from',
          'v0.1.0',
          '--date',
          '2026-12-03',
          '--stdout',
        ],
        { cwd: REPO_ROOT, encoding: 'utf-8' },
      );
      expect(res.status).toBe(0);
      expect(res.stdout).toContain('### Other');
      expect(res.stdout).toContain('wip quick patch');
      expect(res.stdout).toContain('(#42)');
      expect(res.stderr).toContain('NONCONFORMING_COMMIT');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 20000);

  it('release-notes-versions-consistent: fails when any workspace package.json version differs from target release version', () => {
    expect(fs.existsSync(SCRIPT_PATH)).toBe(true);
    const dir = initScratchGitRepo('0.1.0');
    try {
      fs.writeFileSync(
        path.join(dir, 'packages/cli/package.json'),
        JSON.stringify({ name: '@rehan-shashi/timebomb', version: '9.9.9' }, null, 2),
      );
      commitSynthetic(dir, 'feat(cli): x', 'a.ts', '1', '2026-12-01T00:00:00Z');
      const res = spawnSync(
        process.execPath,
        [SCRIPT_PATH, '--repo', dir, '--version', '0.1.0', '--date', '2026-12-02', '--stdout'],
        { cwd: REPO_ROOT, encoding: 'utf-8' },
      );
      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain('9.9.9');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 20000);

  it('release-notes-no-emails: contributor list never prints email addresses and supports non-ASCII names', () => {
    expect(fs.existsSync(SCRIPT_PATH)).toBe(true);
    const dir = initScratchGitRepo('0.2.0');
    try {
      commitSynthetic(dir, 'chore: init', 'README.md', 'v1', '2026-12-01T00:00:00Z');
      execFileSync('git', ['tag', 'v0.1.0'], { cwd: dir });
      commitSynthetic(
        dir,
        'feat(core): add normalization',
        'x.ts',
        '1',
        '2026-12-02T00:00:00Z',
        'José García <jose.private@proton.me>',
      );
      const out = execFileSync(
        process.execPath,
        [
          SCRIPT_PATH,
          '--repo',
          dir,
          '--version',
          '0.2.0',
          '--from',
          'v0.1.0',
          '--date',
          '2026-12-03',
          '--stdout',
        ],
        { cwd: REPO_ROOT, encoding: 'utf-8' },
      );
      expect(out).not.toContain('@proton.me');
      expect(out).not.toContain('jose.private');
      expect(out).toContain('José García');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }

    const releaseBody = fs.readFileSync(path.join(REPO_ROOT, 'docs/releases/0.1.0.md'), 'utf-8');
    expect(releaseBody).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  }, 20000);

  it('release-notes-no-unsourced-claims: forbids hype/performance words and unsourced percentages in release notes', () => {
    const releaseBody = fs.readFileSync(path.join(REPO_ROOT, 'docs/releases/0.1.0.md'), 'utf-8');
    const changelog = fs.readFileSync(path.join(REPO_ROOT, 'CHANGELOG.md'), 'utf-8');
    for (const doc of [releaseBody, changelog]) {
      expect(doc).not.toMatch(/\b(faster|better|improved performance)\b/i);
      const lines = doc.split(/\r?\n/);
      for (const l of lines) {
        if (/\d+\s*%/.test(l)) {
          const sourced =
            l.includes('verification-log') || l.includes('pilot') || l.includes('HUMAN:');
          expect(sourced, `Unsourced % claim in line: ${l}`).toBe(true);
        }
      }
    }
  }, 20000);

  it('release-notes-security-no-details: sanitizes security fixes without exploit details and inserts HUMAN advisory placeholder', () => {
    expect(fs.existsSync(SCRIPT_PATH)).toBe(true);
    const dir = initScratchGitRepo('0.2.0');
    try {
      commitSynthetic(dir, 'chore: init', 'README.md', 'v1', '2026-12-01T00:00:00Z');
      execFileSync('git', ['tag', 'v0.1.0'], { cwd: dir });
      commitSynthetic(
        dir,
        'fix(security): prevent RCE payload $(whoami) via crafted YAML tag in parsers',
        'y.ts',
        '1',
        '2026-12-02T00:00:00Z',
      );
      const out = execFileSync(
        process.execPath,
        [
          SCRIPT_PATH,
          '--repo',
          dir,
          '--version',
          '0.2.0',
          '--from',
          'v0.1.0',
          '--date',
          '2026-12-03',
          '--stdout',
        ],
        { cwd: REPO_ROOT, encoding: 'utf-8' },
      );
      expect(out).toContain('Security: fixed an issue in');
      expect(out).toContain('HUMAN: advisory link');
      expect(out).not.toContain('whoami');
      expect(out).not.toContain('RCE payload');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 20000);

  it('changelog-format-valid: validates CHANGELOG.md, DRAFT header on docs/releases/0.1.0.md, and unchecked human checklist', () => {
    const changelogPath = path.join(REPO_ROOT, 'CHANGELOG.md');
    const relPath = path.join(REPO_ROOT, 'docs/releases/0.1.0.md');
    const checkPath = path.join(REPO_ROOT, 'docs/releases/0.1.0-human-checklist.md');

    expect(fs.existsSync(changelogPath)).toBe(true);
    expect(fs.existsSync(relPath)).toBe(true);
    expect(fs.existsSync(checkPath)).toBe(true);

    const cl = fs.readFileSync(changelogPath, 'utf-8');
    expect(cl).toContain('# Changelog');
    expect(cl).toMatch(/## \[0\.1\.0\] - \d{4}-\d{2}-\d{2}/);

    const rel = fs.readFileSync(relPath, 'utf-8');
    expect(rel.split(/\r?\n/)[0]!.trim()).toBe('DRAFT (agent-prepared; requires human review)');
    expect(rel).toContain('HUMAN: green CI run URL');
    expect(rel).toContain('HUMAN: determinism-matrix and net-denied-scan results');
    expect(rel).toContain('HUMAN: provenance/SBOM/checksum links');

    const chk = fs.readFileSync(checkPath, 'utf-8');
    expect(chk).not.toMatch(/\[[xX]\]/);
    const boxes = chk.match(/\[ \]/g) ?? [];
    expect(boxes.length).toBe(7);
  }, 20000);

  it('release-notes-first-release-template: 0.1.0 explicitly states first public release, supported vs unsupported tech, and heuristic parsing limitations', () => {
    const rel = fs.readFileSync(path.join(REPO_ROOT, 'docs/releases/0.1.0.md'), 'utf-8');
    expect(rel.toLowerCase()).toContain('first public release');
    expect(rel).toContain('Terraform');
    expect(rel.toLowerCase()).toContain('heuristic');
    expect(rel).toContain('docs/limitations.md');
  }, 20000);

  it('release-notes-ignores-target-tag-on-head: excludes current release tag pointing at HEAD when resolving previous tag', () => {
    const dir = initScratchGitRepo('0.2.0');
    try {
      commitSynthetic(dir, 'chore: init', 'README.md', 'v1', '2026-12-01T00:00:00Z');
      execFileSync('git', ['tag', 'v0.1.0'], { cwd: dir });
      commitSynthetic(dir, 'feat(cli): add new scan output', 'a.ts', '1', '2026-12-02T00:00:00Z');
      execFileSync('git', ['tag', '-a', 'v0.2.0', '-m', 'Release v0.2.0'], { cwd: dir });
      const out = execFileSync(
        process.execPath,
        [SCRIPT_PATH, '--repo', dir, '--version', '0.2.0', '--date', '2026-12-03', '--stdout'],
        { cwd: REPO_ROOT, encoding: 'utf-8' },
      );
      expect(out).toContain('add new scan output');
      expect(out).toContain('v0.1.0...v0.2.0');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 20000);
});
