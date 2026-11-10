import { describe, it, expect, vi } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { runPipeline } from '../packages/cli/src/pipeline.js';
import { runDiff } from '../packages/cli/src/commands/diff.js';
import { reverseTraverse } from '../packages/graph/src/index.js';
import { renderMarkdownReport } from '../packages/report/src/markdown.js';
import { runAction, GitHubClient, COMMENT_SIGNATURE } from '../packages/action/src/index.js';

const PINNED_NOW = '2026-12-10T00:00:00.000Z';
const DIFF_BASE_DIR = path.resolve(__dirname, '../fixtures/diff-base');
const DIFF_HEAD_DIR = path.resolve(__dirname, '../fixtures/diff-head');

describe('Phase R10c: Diff Scenario and RepoRef Verification', () => {
  it('diff-reach-increases: head cert hardReach > base, new service and endpoint in impact, new edge evidence in diff', async () => {
    const baseResult = await runPipeline({
      repoPath: DIFF_BASE_DIR,
      now: PINNED_NOW,
    });
    const headResult = await runPipeline({
      repoPath: DIFF_HEAD_DIR,
      now: PINNED_NOW,
    });

    const certFindingId = 'find_eee53132eef3ba2701074f17734f023095faa811adf9d1b1ce41ec4b49e1702a';
    const baseImpact = baseResult.report.impacts?.find((i) => i.findingId === certFindingId);
    const headImpact = headResult.report.impacts?.find((i) => i.findingId === certFindingId);

    expect(baseImpact).toBeDefined();
    expect(headImpact).toBeDefined();

    // 1. Head hardReach strictly greater than base
    expect(headImpact!.hardReach).toBeGreaterThan(baseImpact!.hardReach);
    expect(baseImpact!.hardReach).toBe(4);
    expect(headImpact!.hardReach).toBe(7);

    // 2. Head impact contains second service (admin) and new endpoint (GET /health)
    const { hardNodes: headHardNodes } = reverseTraverse(
      headImpact!.nodeId!,
      headResult.graphStore,
    );
    expect(
      Array.from(headHardNodes).some((n) => headResult.graphStore.getNode(n)?.label === 'admin'),
    ).toBe(true);
    expect(
      Array.from(headHardNodes).some(
        (n) => headResult.graphStore.getNode(n)?.label === 'GET /health',
      ),
    ).toBe(true);

    // 3. Diff output lists new reach delta with file:line evidence for the new edges
    const diffResult = await runDiff({
      base: DIFF_BASE_DIR,
      head: DIFF_HEAD_DIR,
      format: 'markdown',
      now: PINNED_NOW,
    });

    expect(diffResult.diff.totalHardReachDelta).toBe(5); // cert (+3) + node eol (+2)
    expect(diffResult.diff.totalDegradedReachDelta).toBe(0);

    // Cert finding changed entry
    const certChanged = diffResult.diff.changedFindings.find((c) => c.before.id === certFindingId);
    expect(certChanged).toBeDefined();
    expect(certChanged!.hardReachDelta).toBe(3);
    expect(certChanged!.degradedReachDelta).toBe(0);
    expect(certChanged!.newEdges).toBeDefined();
    expect(certChanged!.newEdges.length).toBeGreaterThan(0);

    // Assert file:line evidence exists in new edges and markdown
    expect(diffResult.formatted).toContain('docker-compose.yml:10');
    expect(diffResult.formatted).toContain('src/gateway.js:1');
    expect(diffResult.formatted).toContain('src/gateway.js:5');

    // 4. Output states hard vs degraded reach separately
    expect(diffResult.formatted).toContain('Downstream Hard Reach');
    expect(diffResult.formatted).toContain('Downstream Degraded Reach');
    expect(diffResult.formatted).toContain('Hard Reach Delta');
    expect(diffResult.formatted).toContain('Degraded Reach Delta');

    // 5. Action PR comment renderer produces comment from diff
    const comments: string[] = [];
    const mockClient: GitHubClient = {
      findComment: vi.fn().mockResolvedValue(null),
      createComment: vi.fn().mockImplementation(async (_owner, _repo, _pr, body) => {
        comments.push(body);
      }),
      updateComment: vi.fn().mockResolvedValue(undefined),
    };

    const tmpBaseReport = path.join(os.tmpdir(), `base-report-${Date.now()}.json`);
    const tmpSarif = path.join(os.tmpdir(), `diff-${Date.now()}.sarif`);
    try {
      fs.writeFileSync(tmpBaseReport, JSON.stringify(baseResult.report), 'utf-8');

      const actionOut = await runAction(
        {
          repoPath: DIFF_HEAD_DIR,
          now: PINNED_NOW,
          baseReportPath: tmpBaseReport,
          sarifFile: tmpSarif,
          postComment: true,
          prNumber: 99,
          repoOwner: 'timebomb-dev',
          repoName: 'timebomb',
        },
        mockClient,
      );

      expect(actionOut.commentPosted).toBe(true);
      expect(comments.length).toBe(1);
      expect(comments[0]).toContain(COMMENT_SIGNATURE);
      expect(comments[0]).toContain('docker-compose.yml:10');
      expect(comments[0]).toContain('src/gateway.js:5');
    } finally {
      if (fs.existsSync(tmpBaseReport)) fs.unlinkSync(tmpBaseReport);
      if (fs.existsSync(tmpSarif)) fs.unlinkSync(tmpSarif);
    }
  });

  it('repo-ref-explicit-only: two differently named dirs without flag produce identical output; with flag produce identical output', async () => {
    const tmpA = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-repo-alpha-'));
    const tmpB = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-repo-beta-'));

    try {
      // Copy cascade-basic fixture into both dirs
      const srcFixture = path.resolve(__dirname, '../fixtures/cascade-basic');
      fs.cpSync(srcFixture, tmpA, { recursive: true });
      fs.cpSync(srcFixture, tmpB, { recursive: true });

      // Run without repoRef flag
      const resA_noRef = await runPipeline({ repoPath: tmpA, now: PINNED_NOW });
      const resB_noRef = await runPipeline({ repoPath: tmpB, now: PINNED_NOW });

      expect(JSON.stringify(resA_noRef.report)).toBe(JSON.stringify(resB_noRef.report));
      const mdA = renderMarkdownReport(resA_noRef.report);
      const mdB = renderMarkdownReport(resB_noRef.report);
      expect(mdA).toBe(mdB);

      // Run with explicit repoRef flag
      const resA_ref = await runPipeline({
        repoPath: tmpA,
        repoRef: 'custom-org/custom-repo',
        now: PINNED_NOW,
      });
      const resB_ref = await runPipeline({
        repoPath: tmpB,
        repoRef: 'custom-org/custom-repo',
        now: PINNED_NOW,
      });

      expect(JSON.stringify(resA_ref.report)).toBe(JSON.stringify(resB_ref.report));
      const mdA_ref = renderMarkdownReport(resA_ref.report);
      const mdB_ref = renderMarkdownReport(resB_ref.report);
      expect(mdA_ref).toBe(mdB_ref);
      expect(mdA_ref).toContain('- **Target Repository**: `custom-org/custom-repo`');
    } finally {
      fs.rmSync(tmpA, { recursive: true, force: true });
      fs.rmSync(tmpB, { recursive: true, force: true });
    }
  });

  it('markdown-header-placeholder: absent repoRef prints placeholder in markdown', async () => {
    const result = await runPipeline({
      repoPath: path.resolve(__dirname, '../fixtures/cascade-basic'),
      now: PINNED_NOW,
    });

    const md = renderMarkdownReport(result.report);
    expect(md).toContain('- **Target Repository**: (not specified; pass --repo-ref)');
    expect(md).not.toContain('- **Target Repository**: `repository`');
  });
});
