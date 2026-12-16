import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { ALL_DETECTORS } from '@rehan-shashi/timebomb-detectors';

const REPO_ROOT = path.resolve(__dirname, '..');
const README_PATH = path.join(REPO_ROOT, 'README.md');
const TAXONOMY_PATH = path.join(REPO_ROOT, 'docs/taxonomy.md');
const CLI_BIN = path.join(REPO_ROOT, 'packages/cli/dist/bin/timebomb.js');

function getReadme(): string {
  return fs.readFileSync(README_PATH, 'utf-8');
}

describe('README Accuracy, Truthfulness & Synchronization Tests', () => {
  it('readme-required-sections-present: single H1, H2-only headings in required order, Status line, and TOC rule respected', () => {
    const raw = getReadme();
    const withoutCode = raw.replace(/```[\s\S]*?```/g, '');
    const h1s = withoutCode.match(/^# .+$/gm) ?? [];
    expect(h1s.length).toBe(1);

    const h3OrDeeper = withoutCode.match(/^#{3,} .+$/gm) ?? [];
    expect(h3OrDeeper, `H3+ headings forbidden in README: ${h3OrDeeper.join(', ')}`).toEqual([]);

    const h2s = (withoutCode.match(/^## .+$/gm) ?? []).map((h) => h.slice(3).trim());
    const expectedOrder = [
      'Contents',
      'What It Does',
      '30-Second Quickstart',
      'Example Output',
      'What It Detects',
      'How the Impact Graph Works',
      'Guarantees',
      'Commands and Exit Codes',
      'CI Usage',
      'Configuration and Suppressions',
      'Limitations and Known False-Positive Patterns',
      'FAQ',
      'Contributing, Security, and License',
    ];
    expect(h2s).toEqual(expectedOrder);

    // Status line near the top referencing limitations.md
    const headerSlice = raw.split('\n').slice(0, 20).join('\n');
    expect(headerSlice).toContain('Status:');
    expect(headerSlice).toContain('docs/limitations.md');

    // Badge count <= 3 and only CI/License
    const badgeImages = raw.match(/!\[[^\]]*\]\([^)]+\)/g) ?? [];
    expect(badgeImages.length).toBeLessThanOrEqual(3);
  });

  it('readme-length-cap: README stays strictly <= 250 lines and syncs with packages/cli/README.md', () => {
    const raw = getReadme();
    const lines = raw.split(/\r?\n/);
    expect(lines.length).toBeLessThanOrEqual(250);

    const cliReadme = fs.readFileSync(path.join(REPO_ROOT, 'packages/cli/README.md'), 'utf-8');
    expect(cliReadme).toContain('README.md');
    expect(cliReadme).toContain('explain-rule');
    expect(cliReadme).toContain('--graph-out');
  });

  it('readme-commands-run: fenced ```bash run blocks execute cleanly against fixtures and match documented excerpts', () => {
    const raw = getReadme();
    const blocks = [...raw.matchAll(/```(?:bash|sh)\s+run\r?\n([\s\S]*?)```/g)];
    expect(blocks.length, 'Expected at least one ```bash run block in README.md').toBeGreaterThan(
      0,
    );

    let fullStdout = '';
    for (const block of blocks) {
      const cmds = block[1]!
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && !l.startsWith('#'));

      for (const cmd of cmds) {
        const parts = cmd.split(/\s+/);
        expect(parts[0]).toBe('node');
        const res = spawnSync(process.execPath, parts.slice(1), {
          cwd: REPO_ROOT,
          encoding: 'utf-8',
          timeout: 15000,
        });
        expect(res.status, `Command failed (${cmd}): ${res.stderr}`).toBe(0);
        fullStdout += res.stdout;
      }
    }

    // Check excerpt block directly in README matches real CLI output lines
    expect(raw).toContain('certs/server.crt');
    expect(fullStdout).toContain('TB-CERT-001');
    expect(fullStdout).toContain('find_eee5313');
    expect(fullStdout).toContain('Hard Reach (Total Failure):     4 downstream node(s)');
  }, 20000);

  it('readme-flags-exist: every CLI command and flag in README matches timebomb --help, and all stable CLI flags appear in README', () => {
    const raw = getReadme();
    const helpOut = execFileSync(process.execPath, [CLI_BIN, '--help'], {
      cwd: REPO_ROOT,
      encoding: 'utf-8',
    });

    // Extract commands from HELP_TEXT
    const cmdMatches = [
      ...helpOut.matchAll(
        /^\s{2}(scan|explain|explain-rule|whatif|why-critical|chokepoints|diff)\b/gm,
      ),
    ].map((m) => m[1]!);
    expect(cmdMatches.length).toBe(7);

    // Extract flags from HELP_TEXT Global Options
    const helpFlags = new Set(
      [...helpOut.matchAll(/(--[a-z0-9-]+|(?<=,\s)-[a-z])\b/g)].map((m) => m[1]!),
    );
    expect(helpFlags.size).toBeGreaterThan(10);

    // Every command and flag in HELP_TEXT must appear in README Commands section
    const commandsSecMatch = raw.match(/## Commands and Exit Codes([\s\S]*?)(?=\n## |$)/);
    expect(commandsSecMatch, 'Missing ## Commands and Exit Codes section').toBeTruthy();
    const commandsSec = commandsSecMatch![1]!;

    for (const cmd of cmdMatches) {
      expect(commandsSec, `Command "${cmd}" missing from README Commands table`).toContain(
        `\`${cmd}`,
      );
    }
    for (const flag of helpFlags) {
      expect(commandsSec, `CLI flag "${flag}" missing from README Commands table`).toMatch(
        new RegExp(`\`${flag}(?:\\s|<|\`)`),
      );
    }

    // Every --flag token inside ## Commands and Exit Codes must actually exist in HELP_TEXT
    const readmeCmdFlags = [...commandsSec.matchAll(/`(--[a-z0-9-]+)(?:\s|<|`)/g)].map(
      (m) => m[1]!,
    );
    for (const f of readmeCmdFlags) {
      expect(helpFlags.has(f), `README documents unknown CLI flag "${f}" not in --help`).toBe(true);
    }
  }, 20000);

  it('readme-detector-table-matches-registry: README What It Detects table matches ALL_DETECTORS registry and docs/taxonomy.md', () => {
    const raw = getReadme();
    const taxonomy = fs.readFileSync(TAXONOMY_PATH, 'utf-8');

    const detectSecMatch = raw.match(/## What It Detects([\s\S]*?)(?=\n## |$)/);
    expect(detectSecMatch, 'Missing ## What It Detects section').toBeTruthy();
    const detectRows = detectSecMatch![1]!
      .split(/\r?\n/)
      .filter((l) => l.trim().startsWith('|') && l.includes('TB-'));

    expect(detectRows.length).toBe(ALL_DETECTORS.length);

    for (const detector of ALL_DETECTORS) {
      const expectedConf = detector.defaultConfidence;
      const expectedTier = detector.experimental ? 'experimental' : 'stable';

      const readmeRow = detectRows.find((r) => r.includes(detector.id));
      expect(readmeRow, `Missing ${detector.id} in README table`).toBeTruthy();
      expect(readmeRow).toContain(expectedConf);
      expect(readmeRow).toContain(expectedTier);

      const taxRow = taxonomy
        .split(/\r?\n/)
        .find((l) => l.trim().startsWith('|') && l.includes(detector.id));
      expect(taxRow, `Missing ${detector.id} in docs/taxonomy.md`).toBeTruthy();
      expect(taxRow).toContain(expectedConf);
      expect(taxRow).toContain(expectedTier);
    }
  });

  it('readme-links-valid and readme-no-absolute-paths: relative links & heading anchors exist; zero host paths', () => {
    const raw = getReadme();
    const withoutCode = raw.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]+`/g, '');

    // Check relative links and internal anchors
    const headingSlugs = new Set(
      (withoutCode.match(/^#{1,6} .+$/gm) ?? []).map((h) =>
        h
          .replace(/^#+\s+/, '')
          .toLowerCase()
          .replace(/[^a-z0-9\s-]/g, '')
          .trim()
          .replace(/\s+/g, '-'),
      ),
    );

    const links = [...withoutCode.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)];
    for (const m of links) {
      const target = m[1]!;
      if (target.startsWith('http://') || target.startsWith('https://')) continue;
      if (target.startsWith('#')) {
        expect(headingSlugs.has(target.slice(1)), `Broken README anchor: ${target}`).toBe(true);
        continue;
      }
      const filePart = target.split('#')[0]!.split('?')[0]!;
      const resolved = path.resolve(REPO_ROOT, filePart);
      expect(fs.existsSync(resolved), `Broken relative link in README: ${target}`).toBe(true);
    }

    // No absolute OS paths anywhere in README
    expect(raw).not.toMatch(/[A-Za-z]:\\/);
    expect(raw).not.toMatch(/(?:\/Users\/|\/home\/|\/var\/|file:\/\/)/);
  });

  it('readme-no-unsourced-numbers: rejects unsourced metric claims (%, repos, files/sec, x faster) outside code fences', () => {
    const raw = getReadme();
    const proseOnly = raw.replace(/```[\s\S]*?```/g, '');
    const lines = proseOnly.split(/\r?\n/);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      if (line.includes('HUMAN:')) continue;
      const hasSuspiciousMetric =
        /\b\d+(?:\.\d+)?\s*%|\b\d+\s+repos\b|\bfiles\/sec\b|\bx\s+faster\b/i.test(line);
      if (hasSuspiciousMetric) {
        const hasSourceLink = line.includes('docs/verification-log.md') || line.includes('pilot');
        expect(hasSourceLink, `README line ${i + 1} has unsourced numeric claim: "${line}"`).toBe(
          true,
        );
      }
    }
  });

  it('readme-no-placeholder-leaks: forbids unlabelled placeholders (only literal HUMAN: allowed)', () => {
    const raw = getReadme();
    const proseWithoutRules = raw
      .replace(/TB-TODO-001/g, '')
      .replace(/(?:TODO|FIXME)\([^)]*\)/g, '');
    expect(proseWithoutRules).not.toMatch(/\b(TBD|FIXME|XXX|lorem ipsum|<placeholder>)\b/i);
    expect(proseWithoutRules).not.toMatch(/\bTODO\b/);
    expect(raw).toContain('HUMAN:');
  });
});
