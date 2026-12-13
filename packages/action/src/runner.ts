import fs from 'node:fs';
import path from 'node:path';
import { Diagnostic, stableStringify } from '@rehan-shashi/timebomb-schema';
import {
  capPrComment,
  sanitizeForMarkdownProse,
  sanitizeForTerminal,
} from '@rehan-shashi/timebomb-redact';
import { runScan, runDiff } from '@rehan-shashi/timebomb';
import { renderSarifReport } from '@rehan-shashi/timebomb-report';
import { ActionInputs, ActionOutputs, GitHubClient, validateActionInputs } from './types.js';

export const COMMENT_SIGNATURE = '<!-- timebomb-pr-comment -->';

/**
 * Sanitizes and byte-caps markdown intended for `$GITHUB_STEP_SUMMARY` (SAFE-1).
 */
export function formatStepSummary(rawMarkdown: string, maxBytes = 1_048_576): string {
  const cleaned = rawMarkdown
    .replace(/<script[\s\S]*?<\/script>/gi, '[REMOVED_SCRIPT]')
    .replace(/<\/?[a-zA-Z][^>]*>/g, '');
  const sanitizedLines = cleaned
    .split(/\r\n|\r|\n/)
    .map((line) => sanitizeForMarkdownProse(sanitizeForTerminal(line)));
  const joined = sanitizedLines.join('\n');
  if (Buffer.byteLength(joined, 'utf-8') <= maxBytes) {
    return joined;
  }
  const notice = '\n\n*[Step summary truncated at byte budget]*';
  const budget = Math.max(0, maxBytes - Buffer.byteLength(notice, 'utf-8'));
  return Buffer.from(joined, 'utf-8').subarray(0, budget).toString('utf-8') + notice;
}

export async function runAction(
  inputs: ActionInputs,
  client?: GitHubClient,
): Promise<ActionOutputs> {
  validateActionInputs(inputs);

  const repoPath = path.resolve(inputs.repoPath);
  const sarifPath = path.resolve(inputs.sarifFile ?? 'timebomb.sarif');
  const diagnostics: Diagnostic[] = [];

  if (inputs.isShallowClone) {
    diagnostics.push({
      code: 'ACTION_SHALLOW_CLONE',
      message: 'Repository checkout appears shallow; historical diff baseline may be unavailable',
      severity: 'info',
    });
  }

  // Run offline static scan without GitHub credentials
  const scanResult = await runScan({
    repoPath,
    now: inputs.now,
    failOn: inputs.failOn,
    format: 'sarif',
    quiet: true,
  });

  // Write SARIF report cleanly (enforcing GitHub limits)
  const sarifData = renderSarifReport(scanResult.report);
  fs.mkdirSync(path.dirname(sarifPath), { recursive: true });
  fs.writeFileSync(sarifPath, stableStringify(sarifData, 2), 'utf-8');

  const totalHardReach = (scanResult.report.impacts ?? []).reduce((acc, i) => acc + i.hardReach, 0);
  const totalDegradedReach = (scanResult.report.impacts ?? []).reduce(
    (acc, i) => acc + i.degradedReach,
    0,
  );

  let commentPosted = false;
  let stepSummary = '';

  if (inputs.postComment) {
    if (!inputs.baseReportPath || !fs.existsSync(inputs.baseReportPath)) {
      diagnostics.push({
        code: 'ACTION_BASE_UNAVAILABLE',
        message:
          'Base report unavailable (first PR, deleted base commit, or shallow clone); skipping PR diff comment cleanly',
        severity: 'info',
      });
    } else {
      try {
        const diffResult = await runDiff({
          base: inputs.baseReportPath,
          head: repoPath,
          format: 'markdown',
          now: inputs.now,
        });

        const caveatBlock = [
          ``,
          `**Reach Summary**: Hard Reach=${totalHardReach}, Degraded Reach=${totalDegradedReach}.`,
          `*Note (LOWER-1): Blast-radius reach is a conservative static lower bound; non-blocking \`observes\` edges never propagate. Rule docs: [taxonomy](https://github.com/timebomb-dev/timebomb/blob/main/docs/taxonomy.md).*`,
          `*Scanned with [Timebomb](https://github.com/timebomb-dev/timebomb)*`,
        ].join('\n');

        const commentBody = capPrComment(
          `${COMMENT_SIGNATURE}\n${diffResult.formatted}${caveatBlock}`,
        );
        stepSummary = formatStepSummary(commentBody);

        if (client && inputs.prNumber && inputs.repoOwner && inputs.repoName) {
          const existing = await client.findComment(
            inputs.repoOwner,
            inputs.repoName,
            inputs.prNumber,
            COMMENT_SIGNATURE,
          );
          if (existing) {
            await client.updateComment(inputs.repoOwner, inputs.repoName, existing.id, commentBody);
          } else {
            await client.createComment(
              inputs.repoOwner,
              inputs.repoName,
              inputs.prNumber,
              commentBody,
            );
          }
          commentPosted = true;
        }
      } catch (err) {
        diagnostics.push({
          code: 'ACTION_COMMENT_SKIPPED',
          message: `Skipped PR comment gracefully: ${err instanceof Error ? err.message : String(err)}`,
          severity: 'warning',
        });
      }
    }
  }

  return {
    findingsCount: scanResult.report.findings.length,
    hardReach: totalHardReach,
    sarifFile: sarifPath,
    commentPosted,
    exitCode: scanResult.exitCode,
    ...(diagnostics.length > 0 ? { diagnostics } : {}),
    ...(stepSummary ? { stepSummary } : {}),
  };
}
