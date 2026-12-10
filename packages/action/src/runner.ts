import fs from 'node:fs';
import path from 'node:path';
import { stableStringify } from '@timebomb/schema';
import { capPrComment } from '@timebomb/redact';
import { runScan, runDiff } from '@timebomb/cli';
import { renderSarifReport } from '@timebomb/report';
import { ActionInputs, ActionOutputs, GitHubClient } from './types.js';

export const COMMENT_SIGNATURE = '<!-- timebomb-pr-comment -->';

export async function runAction(
  inputs: ActionInputs,
  client?: GitHubClient,
): Promise<ActionOutputs> {
  const repoPath = path.resolve(inputs.repoPath);
  const sarifPath = path.resolve(inputs.sarifFile ?? 'timebomb.sarif');

  // Run scan
  const scanResult = await runScan({
    repoPath,
    now: inputs.now,
    failOn: inputs.failOn,
    format: 'sarif',
  });

  // Write SARIF output
  const sarifData = renderSarifReport(scanResult.report);
  fs.writeFileSync(sarifPath, stableStringify(sarifData, 2), 'utf-8');

  const totalHardReach = (scanResult.report.impacts ?? []).reduce((acc, i) => acc + i.hardReach, 0);

  let commentPosted = false;

  // Handle PR diff comment if baseline is available and PR context is provided
  if (
    inputs.postComment &&
    inputs.baseReportPath &&
    client &&
    inputs.prNumber &&
    inputs.repoOwner &&
    inputs.repoName
  ) {
    let commentBody = '';
    try {
      const diffResult = await runDiff({
        base: inputs.baseReportPath,
        head: repoPath,
        format: 'markdown',
        now: inputs.now,
      });

      commentBody = capPrComment(
        `${COMMENT_SIGNATURE}\n${diffResult.formatted}\n\n*Scanned with [Timebomb](https://github.com/timebomb-dev/timebomb)*`,
      );

      const existing = await client.findComment(
        inputs.repoOwner,
        inputs.repoName,
        inputs.prNumber,
        COMMENT_SIGNATURE,
      );

      if (existing) {
        await client.updateComment(inputs.repoOwner, inputs.repoName, existing.id, commentBody);
      } else {
        await client.createComment(inputs.repoOwner, inputs.repoName, inputs.prNumber, commentBody);
      }
      commentPosted = true;
    } catch (err) {
      console.warn('[Action] Could not post PR comment:', err);
    }
  }

  return {
    findingsCount: scanResult.report.findings.length,
    hardReach: totalHardReach,
    sarifFile: sarifPath,
    commentPosted,
    exitCode: scanResult.exitCode,
  };
}
