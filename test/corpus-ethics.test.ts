import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCorpusBatch } from '../corpus/src/index.js';

const ROOT_DIR = path.resolve(__dirname, '..');

describe('Phase R23 Acceptance: Corpus Reproducibility, Data Minimization, Statistical Honesty & Takedown', () => {
  it('manifest-reproducible & corpus-no-snippets-by-default: emits byte-identical manifest without code snippets or absolute paths', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r23-man-'));
    try {
      const outA = path.join(tmp, 'outA');
      const outB = path.join(tmp, 'outB');
      const targets = [
        {
          name: 'acme/cascade-sample',
          path: path.join(ROOT_DIR, 'fixtures/cascade-basic'),
          commitSha: '0123456789abcdef0123456789abcdef01234567',
        },
      ];

      await runCorpusBatch(targets, { now: '2026-12-10T00:00:00.000Z', outputDir: outA });
      await runCorpusBatch(targets, { now: '2026-12-10T00:00:00.000Z', outputDir: outB });

      const manA = fs.readFileSync(path.join(outA, 'manifest.json'), 'utf-8');
      const manB = fs.readFileSync(path.join(outB, 'manifest.json'), 'utf-8');
      expect(manA).toBe(manB);

      const parsedMan = JSON.parse(manA) as {
        toolVersion: string;
        configHash: string;
        eolSnapshotId: string;
        now: string;
        repos: Array<{ name: string; commitSha: string }>;
      };
      expect(parsedMan.toolVersion).toBeDefined();
      expect(parsedMan.configHash).toBeDefined();
      expect(parsedMan.eolSnapshotId).toBeDefined();
      expect(parsedMan.now).toBe('2026-12-10T00:00:00.000Z');
      expect(parsedMan.repos[0]?.commitSha).toBe('0123456789abcdef0123456789abcdef01234567');

      // Summary excludes snippets by default (data minimization)
      const summaryA = fs.readFileSync(path.join(outA, 'summary.json'), 'utf-8');
      const summaryB = fs.readFileSync(path.join(outB, 'summary.json'), 'utf-8');
      expect(summaryA).toBe(summaryB);

      const reportsJson = JSON.parse(
        fs.readFileSync(path.join(outA, 'reports.json'), 'utf-8'),
      ) as Record<
        string,
        { findings: Array<{ evidence: Array<{ snippet?: string; file: string }> }> }
      >;
      for (const rep of Object.values(reportsJson)) {
        for (const f of rep.findings) {
          for (const ev of f.evidence) {
            expect(ev.snippet).toBeUndefined();
            expect(ev.file).not.toMatch(/^(?:\/|[a-zA-Z]:)/);
          }
        }
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('corpus-secret-exclusion: repo containing private key or token is excluded from published corpus artifacts and logged privately', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r23-sec-'));
    try {
      const secretRepo = path.join(tmp, 'secret-repo');
      const cleanRepo = path.join(tmp, 'clean-repo');
      const outDir = path.join(tmp, 'corpus-out');
      fs.mkdirSync(secretRepo, { recursive: true });
      fs.mkdirSync(cleanRepo, { recursive: true });

      const privHeader = ['-----BEGIN RSA ', 'PRIVATE KEY-----'].join('');
      const privFooter = ['-----END RSA ', 'PRIVATE KEY-----'].join('');
      fs.writeFileSync(path.join(secretRepo, 'deploy.pem'), `${privHeader}\nFAKE\n${privFooter}\n`);
      fs.writeFileSync(
        path.join(cleanRepo, 'package.json'),
        JSON.stringify({ name: 'clean', engines: { node: '18.x' } }),
      );

      const res = await runCorpusBatch(
        [
          { name: 'org/secret-repo', path: secretRepo },
          { name: 'org/clean-repo', path: cleanRepo },
        ],
        { now: '2026-12-10T00:00:00.000Z', outputDir: outDir },
      );

      expect(res.reports['org/secret-repo']).toBeUndefined();
      expect(res.reports['org/clean-repo']).toBeDefined();

      const excludedLog = path.join(outDir, 'private', 'excluded-secrets.json');
      expect(fs.existsSync(excludedLog)).toBe(true);
      const excludedData = JSON.parse(fs.readFileSync(excludedLog, 'utf-8')) as Array<{
        repo: string;
        secretCount: number;
      }>;
      expect(excludedData.some((e) => e.repo === 'org/secret-repo' && e.secretCount >= 1)).toBe(
        true,
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('optout-removes-from-all-artifacts: purges removed repo from manifest, reports, and summary deterministically', async () => {
    const corpusMod = await import('../corpus/src/index.js');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r23-take-'));
    try {
      const outDir = path.join(tmp, 'out');
      await runCorpusBatch(
        [
          { name: 'acme/repo-one', path: path.join(ROOT_DIR, 'fixtures/cascade-basic') },
          { name: 'acme/repo-two', path: path.join(ROOT_DIR, 'fixtures/linkage-all') },
        ],
        { now: '2026-12-10T00:00:00.000Z', outputDir: outDir },
      );

      await (
        corpusMod as unknown as {
          applyTakedownOptOut: (dir: string, repos: string[]) => void;
        }
      ).applyTakedownOptOut(outDir, ['acme/repo-one']);

      const reportsAfter = JSON.parse(fs.readFileSync(path.join(outDir, 'reports.json'), 'utf-8'));
      expect(reportsAfter['acme/repo-one']).toBeUndefined();
      expect(reportsAfter['acme/repo-two']).toBeDefined();

      const manifestAfter = JSON.parse(
        fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf-8'),
      );
      expect(manifestAfter.repos.some((r: { name: string }) => r.name === 'acme/repo-one')).toBe(
        false,
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('wilson-interval-golden, insufficient-data-label & kappa-golden: computes exact Wilson 95% CIs, Cohen kappa, and flags n<30 insufficient data', async () => {
    const summarizeMod = await import('../corpus/pilot/summarize.mjs');
    const wilson = (
      summarizeMod as unknown as {
        computeWilsonInterval: (tp: number, n: number) => { low: number; high: number };
      }
    ).computeWilsonInterval(24, 30);
    // 24/30 = 0.80 -> 95% Wilson CI ~ [0.6269, 0.9049]
    expect(wilson.low).toBeCloseTo(0.6269, 3);
    expect(wilson.high).toBeCloseTo(0.9049, 3);

    const kappa = (
      summarizeMod as unknown as {
        computeCohensKappa: (a: string[], b: string[]) => number;
      }
    ).computeCohensKappa(['TP', 'TP', 'FP', 'FP', 'TP'], ['TP', 'TP', 'FP', 'TP', 'TP']);
    expect(kappa).toBeCloseTo(0.545, 2);

    const summaryStats = (
      summarizeMod as unknown as {
        summarizeLabelsWithStats: (opts: { labelsCsvContent: string }) => string;
      }
    ).summarizeLabelsWithStats({
      labelsCsvContent: [
        'repo,detector,file,startLine,endLine,findingId,label,notes',
        'r1,TB-CERT-001,a.crt,1,1,f1,TP,',
        'r1,TB-CERT-001,a.crt,2,2,f2,FP,',
      ].join('\n'),
    });
    expect(summaryStats).toContain('insufficient data');
    expect(summaryStats).toContain('[');
  });

  it('publication-gate-checklist-test: governance gate docs exist cleanly with DRAFT headers and HUMAN placeholders', () => {
    const requiredDocs = [
      'docs/corpus-publication-gate.md',
      'policies/TAKEDOWN.md',
      'docs/runbooks/takedown-request.md',
      'docs/pilot-runbook.md',
    ];
    for (const rel of requiredDocs) {
      const text = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf-8');
      expect(text).toContain('DRAFT');
      expect(text).toContain('HUMAN:');
    }
  });
});
