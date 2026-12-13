import { describe, it, expect, vi } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { runAction, GitHubClient, COMMENT_SIGNATURE, getActionMetadata } from '../src/index.js';

const FIXTURE_DIR = path.resolve(__dirname, '../../../fixtures/wp2-parsers');
const SIMULATED_NOW = '2026-03-01T00:00:00.000Z';

describe('@rehan-shashi/timebomb-action GitHub Action runner', () => {
  it('exports action metadata without side effects', () => {
    const meta = getActionMetadata();
    expect(meta.name).toBe('@rehan-shashi/timebomb-action');
    expect(meta.version).toBe('1.0.0');
    expect(meta.description).toContain('GitHub Action wrapper');
  });

  it('runs scan and generates SARIF report without network', async () => {
    const sarifPath = path.resolve(__dirname, 'test-output.sarif');

    try {
      const result = await runAction({
        repoPath: FIXTURE_DIR,
        now: SIMULATED_NOW,
        sarifFile: sarifPath,
        postComment: false,
      });

      expect(result.findingsCount).toBeGreaterThan(0);
      expect(fs.existsSync(sarifPath)).toBe(true);

      const sarifContent = JSON.parse(fs.readFileSync(sarifPath, 'utf-8'));
      expect(sarifContent.version).toBe('2.1.0');
      expect(sarifContent.runs[0].tool.driver.name).toBe('Timebomb');
    } finally {
      if (fs.existsSync(sarifPath)) fs.unlinkSync(sarifPath);
    }
  });

  it('posts PR comment on PR diff when baseline is provided', async () => {
    const sarifPath = path.resolve(__dirname, 'test-diff.sarif');
    const baseReportPath = path.resolve(__dirname, 'mock-base.json');

    const mockBaseReport = {
      schemaVersion: '1.0.0',
      repoRef: 'test',
      scannedAt: SIMULATED_NOW,
      clock: { now: SIMULATED_NOW, isSimulated: true },
      findings: [],
      graphStats: { nodeCount: 1, edgeCount: 0 },
      chokepoints: [],
    };

    fs.writeFileSync(baseReportPath, JSON.stringify(mockBaseReport), 'utf-8');

    const createdComments: string[] = [];
    const mockClient: GitHubClient = {
      findComment: vi.fn().mockResolvedValue(null),
      createComment: vi.fn().mockImplementation(async (_owner, _repo, _pr, body) => {
        createdComments.push(body);
      }),
      updateComment: vi.fn().mockResolvedValue(undefined),
    };

    try {
      const result = await runAction(
        {
          repoPath: FIXTURE_DIR,
          now: SIMULATED_NOW,
          baseReportPath,
          sarifFile: sarifPath,
          postComment: true,
          prNumber: 42,
          repoOwner: 'timebomb-dev',
          repoName: 'timebomb',
        },
        mockClient,
      );

      expect(result.commentPosted).toBe(true);
      expect(mockClient.findComment).toHaveBeenCalledWith(
        'timebomb-dev',
        'timebomb',
        42,
        COMMENT_SIGNATURE,
      );
      expect(mockClient.createComment).toHaveBeenCalledTimes(1);
      expect(createdComments[0]).toContain(COMMENT_SIGNATURE);
      expect(createdComments[0]).toContain('Timebomb Temporal Impact Diff');
    } finally {
      if (fs.existsSync(sarifPath)) fs.unlinkSync(sarifPath);
      if (fs.existsSync(baseReportPath)) fs.unlinkSync(baseReportPath);
    }
  });

  it('updates existing PR comment when found', async () => {
    const sarifPath = path.resolve(__dirname, 'test-update.sarif');
    const baseReportPath = path.resolve(__dirname, 'mock-base-update.json');

    fs.writeFileSync(
      baseReportPath,
      JSON.stringify({
        schemaVersion: '1.0.0',
        repoRef: 'test',
        scannedAt: SIMULATED_NOW,
        clock: { now: SIMULATED_NOW, isSimulated: true },
        findings: [],
        graphStats: { nodeCount: 1, edgeCount: 0 },
        chokepoints: [],
      }),
      'utf-8',
    );

    const updatedComments: string[] = [];
    const mockClient: GitHubClient = {
      findComment: vi.fn().mockResolvedValue({ id: 101, body: 'old comment' }),
      createComment: vi.fn().mockResolvedValue(undefined),
      updateComment: vi.fn().mockImplementation(async (_owner, _repo, commentId, body) => {
        updatedComments.push(`${commentId}:${body}`);
      }),
    };

    try {
      const result = await runAction(
        {
          repoPath: FIXTURE_DIR,
          now: SIMULATED_NOW,
          baseReportPath,
          sarifFile: sarifPath,
          postComment: true,
          prNumber: 42,
          repoOwner: 'timebomb-dev',
          repoName: 'timebomb',
        },
        mockClient,
      );

      expect(result.commentPosted).toBe(true);
      expect(mockClient.updateComment).toHaveBeenCalledWith(
        'timebomb-dev',
        'timebomb',
        101,
        expect.stringContaining(COMMENT_SIGNATURE),
      );
    } finally {
      if (fs.existsSync(sarifPath)) fs.unlinkSync(sarifPath);
      if (fs.existsSync(baseReportPath)) fs.unlinkSync(baseReportPath);
    }
  });
});
