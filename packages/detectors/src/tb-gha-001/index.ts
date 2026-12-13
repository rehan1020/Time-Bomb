import {
  Finding,
  computeDaysRemaining,
  createFindingId,
  createActionNodeId,
  createWorkflowNodeId,
} from '@rehan-shashi/timebomb-schema';
import { parseCalendarDate } from '@rehan-shashi/timebomb-core';
import { splitLines } from '@rehan-shashi/timebomb-parsers';
import {
  loadDefaultSnapshot,
  lookupActionDeprecation,
  resolveRunnerDeprecation,
  isPinnedActionCommitSha,
} from '@rehan-shashi/timebomb-eol-data';
import { Detector, DetectorContext } from '../types.js';

export class GhaDeprecationDetector implements Detector {
  public readonly id = 'TB-GHA-001';
  public readonly name = 'GitHub Action & Runner Deprecation Deadline';
  public readonly defaultConfidence = 'exact' as const;

  public detect(context: DetectorContext): Finding[] {
    const findings: Finding[] = [];
    const snap = context.eolSnapshot ?? loadDefaultSnapshot();
    const snapshotDate = (snap.fetchDate ?? snap.generatedAt).slice(0, 10);
    const nowIso = context.clock.nowIso();
    const nowMs = context.clock.nowMs();
    const maxLineLength = context.config?.limits?.maxLineLength ?? 20000;

    const usesRegex = /uses:\s*['"]?([a-zA-Z0-9_\-./]+@[a-zA-Z0-9_\-.]+)['"]?/g;
    const runsOnRegex = /runs-on:\s*['"]?\[?\s*([a-zA-Z0-9_.-]+)/;
    const actionUsingRegex = /using:\s*['"]?(node12|node16)['"]?/i;

    for (const file of context.files) {
      const lowerPath = file.path.toLowerCase();
      const isWorkflow = lowerPath.includes('.github/workflows');
      const isCompositeAction =
        lowerPath.endsWith('/action.yml') ||
        lowerPath.endsWith('/action.yaml') ||
        lowerPath === 'action.yml' ||
        lowerPath === 'action.yaml';

      if (!isWorkflow && !isCompositeAction) {
        continue;
      }

      const { lines } = splitLines(file.content);
      const topNameMatch = file.content.match(/^name:\s*['"]?([^\r\n'"]+)['"]?/m);
      const wfName =
        topNameMatch?.[1]?.trim() ??
        file.path
          .split('/')
          .pop()
          ?.replace(/\.ya?ml$/, '') ??
        'workflow';
      const wfNodeId = createWorkflowNodeId(file.path, wfName);

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        if (line.length > maxLineLength) continue;
        const lineNum = i + 1;

        // 1. Deprecated `uses:` action refs & pinned-SHA detection
        usesRegex.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = usesRegex.exec(line)) !== null) {
          const actionRef = match[1] ?? '';

          if (isPinnedActionCommitSha(actionRef)) {
            context.diagnostics?.push({
              code: 'GHA_PINNED_SHA_UNRESOLVABLE',
              message: `Pinned commit SHA action "${actionRef}" cannot be mapped to a version offline (unresolvable without network)`,
              file: file.path,
              line: lineNum,
              severity: 'info',
            });
            continue;
          }

          const dep = lookupActionDeprecation(actionRef, nowIso, snap);
          if (dep) {
            const nodeId = createActionNodeId(actionRef, file.path);
            const findingId = createFindingId(
              this.id,
              nodeId,
              file.path,
              lineNum,
              dep.deprecatedAt,
            );
            const parsedDep = parseCalendarDate(dep.deprecatedAt, { role: 'start' });
            const depMs = parsedDep.ok ? parsedDep.utcMs : Date.parse(dep.deprecatedAt);
            const daysRemaining = computeDaysRemaining(depMs, nowMs);

            findings.push({
              id: findingId,
              detectorId: this.id,
              nodeId,
              detonatesAt: dep.deprecatedAt,
              daysRemaining,
              severity: daysRemaining <= 0 ? 'critical' : 'high',
              confidence: this.defaultConfidence,
              status: daysRemaining <= 0 ? 'expired' : 'upcoming',
              evidence: [
                {
                  file: file.path,
                  startLine: lineNum,
                  endLine: lineNum,
                  snippet: line.trim(),
                  message: `Action ${actionRef} deprecated on ${dep.deprecatedAt.slice(0, 10)}, snapshot ${snapshotDate}${
                    dep.reason ? ` (${dep.reason})` : ''
                  }`,
                },
              ],
              remediation: {
                suggestion: dep.replacement
                  ? `Upgrade action from ${actionRef} to ${dep.replacement}.`
                  : `Upgrade action ${actionRef} to a supported version.`,
                docsUrl: 'https://docs.timebomb.dev/detectors/TB-GHA-001',
              },
            });
          }
        }

        // 2. Deprecated `runs-on:` workflow runners (attach to workflow node)
        const runnerMatch = line.match(runsOnRegex);
        if (runnerMatch) {
          const runner = runnerMatch[1] ?? '';
          const runnerDep = resolveRunnerDeprecation(runner, nowIso, snap);
          if (runnerDep) {
            const nodeId = wfNodeId;
            const findingId = createFindingId(
              this.id,
              nodeId,
              file.path,
              lineNum,
              runnerDep.deprecatedAt,
            );
            const parsedDep = parseCalendarDate(runnerDep.deprecatedAt, { role: 'start' });
            const depMs = parsedDep.ok ? parsedDep.utcMs : Date.parse(runnerDep.deprecatedAt);
            const daysRemaining = computeDaysRemaining(depMs, nowMs);

            findings.push({
              id: findingId,
              detectorId: this.id,
              nodeId,
              detonatesAt: runnerDep.deprecatedAt,
              daysRemaining,
              severity: daysRemaining <= 0 ? 'critical' : 'high',
              confidence: this.defaultConfidence,
              status: daysRemaining <= 0 ? 'expired' : 'upcoming',
              evidence: [
                {
                  file: file.path,
                  startLine: lineNum,
                  endLine: lineNum,
                  snippet: line.trim(),
                  message: `GitHub-hosted runner "${runner}" deprecated on ${runnerDep.deprecatedAt.slice(0, 10)}, snapshot ${snapshotDate}${
                    runnerDep.reason ? ` (${runnerDep.reason})` : ''
                  }`,
                },
              ],
              remediation: {
                suggestion: runnerDep.replacement
                  ? `Migrate runs-on from ${runner} to ${runnerDep.replacement}.`
                  : `Migrate runs-on runner "${runner}" to a supported runner image.`,
                docsUrl: 'https://docs.timebomb.dev/detectors/TB-GHA-001',
              },
            });
          }
        }

        // 3. Deprecated composite/JS action `runs.using: node12 | node16`
        if (isCompositeAction) {
          const runtimeMatch = line.match(actionUsingRegex);
          if (runtimeMatch) {
            const runtime = runtimeMatch[1]!.toLowerCase();
            const depIso =
              runtime === 'node12' ? '2022-11-01T00:00:00.000Z' : '2024-04-01T00:00:00.000Z';
            const depMs = Date.parse(depIso);
            const daysRemaining = computeDaysRemaining(depMs, nowMs);
            const nodeId = wfNodeId;
            const findingId = createFindingId(this.id, nodeId, file.path, lineNum, depIso);

            findings.push({
              id: findingId,
              detectorId: this.id,
              nodeId,
              detonatesAt: depIso,
              daysRemaining,
              severity: daysRemaining <= 0 ? 'critical' : 'high',
              confidence: this.defaultConfidence,
              status: daysRemaining <= 0 ? 'expired' : 'upcoming',
              evidence: [
                {
                  file: file.path,
                  startLine: lineNum,
                  endLine: lineNum,
                  snippet: line.trim(),
                  message: `Composite/JavaScript action runtime "${runtime}" deprecated on ${depIso.slice(0, 10)}, snapshot ${snapshotDate}`,
                },
              ],
              remediation: {
                suggestion: 'Upgrade action runs.using runtime to node20 or node24.',
                docsUrl: 'https://docs.timebomb.dev/detectors/TB-GHA-001',
              },
            });
          }
        }
      }
    }

    return findings;
  }
}
