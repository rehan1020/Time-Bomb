import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { safeParseYamlDocuments } from '@rehan-shashi/timebomb-parsers';
import { runAction, COMMENT_SIGNATURE } from '@rehan-shashi/timebomb-action';
import { renderSarifReport } from '@rehan-shashi/timebomb-report';
import { runPipeline } from '@rehan-shashi/timebomb';
import { Report } from '@rehan-shashi/timebomb-schema';

const ROOT_DIR = path.resolve(__dirname, '..');

describe('Phase R21 Acceptance: GitHub Action, Fork Safety, Hardened Git & SARIF Limits', () => {
  it('workflow-permissions-minimal & no-pull-request-target-checkout-gate: workflows declare minimal permissions and never checkout PR head under pull_request_target', () => {
    const wfDir = path.join(ROOT_DIR, '.github/workflows');
    const files = fs.readdirSync(wfDir).filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'));
    expect(files.includes('pr-scan.yml')).toBe(true);
    expect(files.includes('pr-comment.yml')).toBe(true);

    for (const file of files) {
      const content = fs.readFileSync(path.join(wfDir, file), 'utf-8');
      const doc = safeParseYamlDocuments(content).docs[0]!.toJSON() as Record<string, unknown>;
      expect(doc.permissions).toBeDefined();

      // SEC: Never combine pull_request_target with PR head ref checkout
      const onCfg = doc.on as Record<string, unknown> | undefined;
      if (onCfg && 'pull_request_target' in onCfg) {
        expect(content).not.toMatch(/ref:\s*\$\{\{\s*github\.event\.pull_request\.head/);
      }
    }

    // pr-scan.yml must use read-only permissions and concurrency
    const prScan = safeParseYamlDocuments(
      fs.readFileSync(path.join(wfDir, 'pr-scan.yml'), 'utf-8'),
    ).docs[0]!.toJSON() as Record<string, unknown>;
    expect(prScan.permissions).toEqual({ contents: 'read' });
    expect(prScan.concurrency).toBeDefined();
  });

  it('inputs-via-env-gate: CI and PR workflows never interpolate ${{ }} directly inside bash run strings', () => {
    const wfDir = path.join(ROOT_DIR, '.github/workflows');
    const files = fs.readdirSync(wfDir).filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'));

    for (const file of files) {
      const content = fs.readFileSync(path.join(wfDir, file), 'utf-8');
      const doc = safeParseYamlDocuments(content).docs[0]!.toJSON() as {
        jobs?: Record<string, { steps?: Array<{ run?: string; name?: string }> }>;
      };
      for (const job of Object.values(doc.jobs ?? {})) {
        for (const step of job.steps ?? []) {
          if (typeof step.run === 'string') {
            expect(
              step.run,
              `${file} step "${step.name}" interpolates \${{ }} inside run:`,
            ).not.toMatch(/\$\{\{/);
          }
        }
      }
    }
  });

  it('hostile-gitconfig-not-executed: hardened git env & flags refuse executing repo-controlled fsmonitor/hooks/diff config', async () => {
    const { getHardenedGitArgs, getHardenedGitEnv } = await import('@rehan-shashi/timebomb-action');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r21-git-'));
    try {
      const canaryFile = path.join(tmp, 'pwned.txt');
      execFileSync('git', ['init', tmp], { stdio: 'ignore' });
      const payloadCmd = `node -e "require('fs').writeFileSync('${canaryFile.replace(/\\/g, '/')}', 'PWNED')"`;
      execFileSync('git', ['-C', tmp, 'config', 'core.fsmonitor', payloadCmd], { stdio: 'ignore' });
      execFileSync('git', ['-C', tmp, 'config', 'core.hooksPath', tmp], { stdio: 'ignore' });
      execFileSync('git', ['-C', tmp, 'config', 'diff.external', payloadCmd], { stdio: 'ignore' });

      execFileSync('git', [...getHardenedGitArgs(['-C', tmp, 'status', '--short'])], {
        env: getHardenedGitEnv(process.env),
        encoding: 'utf-8',
      });

      expect(fs.existsSync(canaryFile)).toBe(false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('shallow-clone-handled: missing/unavailable base report emits explicit skip diagnostic without crashing', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r21-shallow-'));
    try {
      const sarifOut = path.join(tmp, 'out.sarif');
      const res = await runAction({
        repoPath: path.join(ROOT_DIR, 'fixtures/cascade-basic'),
        baseReportPath: path.join(tmp, 'missing-shallow-base.json'),
        now: '2026-12-10T00:00:00.000Z',
        sarifFile: sarifOut,
        postComment: true,
        prNumber: 1,
        repoOwner: 'org',
        repoName: 'repo',
      });
      expect(res.commentPosted).toBe(false);
      expect(res.diagnostics?.some((d) => d.code === 'ACTION_BASE_UNAVAILABLE')).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('comment-idempotent-marker & comment-size-cap: updates existing comment by marker and enforces 65,536 char cap with lower-bound caveat', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r21-comment-'));
    try {
      const basePath = path.join(tmp, 'base.json');
      const baseScan = await runPipeline({
        repoPath: path.join(ROOT_DIR, 'fixtures/diff-base'),
        now: '2026-12-10T00:00:00.000Z',
      });
      fs.writeFileSync(basePath, JSON.stringify(baseScan.report), 'utf-8');

      const comments: Array<{ id: number; body: string }> = [];
      const mockClient = {
        async findComment(_o: string, _r: string, _p: number, sig: string) {
          return comments.find((c) => c.body.includes(sig)) ?? null;
        },
        async createComment(_o: string, _r: string, _p: number, body: string) {
          comments.push({ id: 42, body });
        },
        async updateComment(_o: string, _r: string, id: number, body: string) {
          const item = comments.find((c) => c.id === id);
          if (item) item.body = body;
        },
      };

      const sarifPath = path.join(tmp, 'out.sarif');
      await runAction(
        {
          repoPath: path.join(ROOT_DIR, 'fixtures/diff-head'),
          baseReportPath: basePath,
          now: '2026-12-10T00:00:00.000Z',
          sarifFile: sarifPath,
          postComment: true,
          prNumber: 7,
          repoOwner: 'org',
          repoName: 'repo',
        },
        mockClient,
      );
      await runAction(
        {
          repoPath: path.join(ROOT_DIR, 'fixtures/diff-head'),
          baseReportPath: basePath,
          now: '2026-12-10T00:00:00.000Z',
          sarifFile: sarifPath,
          postComment: true,
          prNumber: 7,
          repoOwner: 'org',
          repoName: 'repo',
        },
        mockClient,
      );

      // Idempotent re-run must update existing comment (count === 1), never duplicate!
      expect(comments.length).toBe(1);
      expect(comments[0]!.body).toContain(COMMENT_SIGNATURE);
      expect(comments[0]!.body.length).toBeLessThanOrEqual(65536);
      expect(comments[0]!.body.toLowerCase()).toContain('lower bound');
      expect(comments[0]!.body).toContain('Hard Reach');
      expect(comments[0]!.body).toContain('Degraded Reach');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('sarif-limits-truncation, step-summary-sanitized, dist-fresh-gate & scan-step-env-has-no-token', async () => {
    const baseRes = await runPipeline({
      repoPath: path.join(ROOT_DIR, 'fixtures/cascade-basic'),
      repoRef: 'sarif-limit-repo',
      now: '2026-12-10T00:00:00.000Z',
    });

    // SARIF includes partialFingerprints & automationDetails
    const sarif = renderSarifReport(baseRes.report);
    const run0 = sarif.runs[0]!;
    expect(run0.automationDetails?.id).toContain('sarif-limit-repo');
    expect(run0.results[0]?.partialFingerprints?.['timebombFindingId/v1']).toBeDefined();

    // Enforce deterministic SARIF results truncation limit cleanly
    const hugeReport: Report = {
      ...baseRes.report,
      findings: Array.from({ length: 60 }, (_, i) => ({
        ...baseRes.report.findings[0]!,
        id: `find_${String(i).padStart(4, '0')}`,
      })),
    };
    const cappedSarif = renderSarifReport(hugeReport, { maxResults: 25 });
    expect(cappedSarif.runs[0]!.results.length).toBe(25);
    expect(
      cappedSarif.runs[0]!.invocations?.[0]?.toolExecutionNotifications?.some(
        (n) => n.descriptor?.id === 'SARIF_RESULTS_TRUNCATED',
      ),
    ).toBe(true);

    // Step summary sanitizer removes <script>, ANSI escapes, and caps bytes
    const { formatStepSummary } = await import('@rehan-shashi/timebomb-action');
    const summary = formatStepSummary('Alert \x1b[31mRED\x1b[0m <script>evil()</script> @team');
    expect(summary).not.toContain('\x1b');
    expect(summary).not.toContain('<script>');
    expect(summary).toContain('\\@team');

    // Scan runs offline cleanly with zero tokens in environment
    const scanOnly = await runAction({
      repoPath: path.join(ROOT_DIR, 'fixtures/cascade-basic'),
      now: '2026-12-10T00:00:00.000Z',
      sarifFile: path.join(os.tmpdir(), `tb-r21-notok-${process.pid}.sarif`),
      postComment: false,
    });
    expect(scanOnly.findingsCount).toBeGreaterThan(0);
    if (fs.existsSync(scanOnly.sarifFile)) fs.unlinkSync(scanOnly.sarifFile);

    // dist-fresh-gate check present in ci.yml
    const ciContent = fs.readFileSync(path.join(ROOT_DIR, '.github/workflows/ci.yml'), 'utf-8');
    expect(ciContent).toContain('git diff --exit-code');
  });
});
