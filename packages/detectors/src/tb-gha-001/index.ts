import {
  Finding,
  computeDaysRemaining,
  createFindingId,
  createActionNodeId,
} from '@timebomb/schema';
import { parseCalendarDate } from '@timebomb/core';
import { splitLines } from '@timebomb/parsers';
import { lookupActionDeprecation } from '@timebomb/eol-data';
import { Detector, DetectorContext } from '../types.js';

export class GhaDeprecationDetector implements Detector {
  public readonly id = 'TB-GHA-001';
  public readonly name = 'GitHub Action Deprecation Deadline';
  public readonly defaultConfidence = 'exact' as const;

  public detect(context: DetectorContext): Finding[] {
    const findings: Finding[] = [];
    const usesRegex = /uses:\s*['"]?([a-zA-Z0-9_\-./]+@[a-zA-Z0-9_\-.]+)['"]?/g;

    for (const file of context.files) {
      // Look at GitHub Actions workflows
      if (!file.path.includes('.github/workflows')) {
        continue;
      }

      const { lines } = splitLines(file.content);

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        usesRegex.lastIndex = 0;
        let match: RegExpExecArray | null;

        while ((match = usesRegex.exec(line)) !== null) {
          const actionRef = match[1] ?? '';
          const dep = lookupActionDeprecation(actionRef, context.clock.nowIso());

          if (dep) {
            const lineNum = i + 1;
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
            const daysRemaining = computeDaysRemaining(depMs, context.clock.nowMs());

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
                  message: `Action ${actionRef} was deprecated on ${dep.deprecatedAt}${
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
      }
    }

    return findings;
  }
}
