import { Finding, createFindingId, createModuleNodeId } from '@timebomb/schema';
import { splitLines } from '@timebomb/parsers';
import { Detector, DetectorContext } from '../types.js';

export class DateCutoffDetector implements Detector {
  public readonly id = 'TB-DATE-001';
  public readonly name = 'Hardcoded Date Cutoff in Conditional';
  public readonly defaultConfidence = 'heuristic' as const;

  public detect(context: DetectorContext): Finding[] {
    const findings: Finding[] = [];
    const maxLineLength = context.config?.limits?.maxLineLength ?? 20000;
    // Matches comparisons with hardcoded ISO dates: e.g. < new Date('2026-12-31') or > '2026-12-31'
    const dateComparisonRegex =
      /(?:<|>|<=|>=)\s*(?:new\s+Date\s*\(\s*)?['"](\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)?)['"]\s*\)?/g;

    for (const file of context.files) {
      if (
        file.language !== 'typescript' &&
        file.language !== 'javascript' &&
        file.language !== 'python'
      ) {
        continue;
      }

      const { lines } = splitLines(file.content);

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        if (line.length > maxLineLength) {
          continue;
        }
        dateComparisonRegex.lastIndex = 0;
        let match: RegExpExecArray | null;

        while ((match = dateComparisonRegex.exec(line)) !== null) {
          const rawDate = match[1] ?? '';
          const targetIso = rawDate.includes('T') ? rawDate : `${rawDate}T00:00:00.000Z`;
          const parsed = new Date(targetIso);

          if (isNaN(parsed.getTime())) {
            continue;
          }

          const lineNum = i + 1;
          const diffMs = parsed.getTime() - context.clock.nowMs();
          const daysRemaining = Math.floor(diffMs / (1000 * 60 * 60 * 24));

          const nodeId = createModuleNodeId(file.path);
          const findingId = createFindingId(this.id, nodeId, file.path, lineNum, targetIso);

          findings.push({
            id: findingId,
            detectorId: this.id,
            nodeId,
            detonatesAt: targetIso,
            daysRemaining,
            severity: daysRemaining <= 0 ? 'critical' : daysRemaining <= 30 ? 'high' : 'medium',
            confidence: this.defaultConfidence,
            evidence: [
              {
                file: file.path,
                startLine: lineNum,
                endLine: lineNum,
                snippet: line.trim(),
                message: `Conditional logic contains hardcoded date boundary comparing against "${rawDate}".`,
              },
            ],
            remediation: {
              suggestion:
                'Refactor hardcoded date cutoff to use a dynamic feature flag or configuration setting.',
              docsUrl: 'https://docs.timebomb.dev/detectors/TB-DATE-001',
            },
          });
        }
      }
    }

    return findings;
  }
}
