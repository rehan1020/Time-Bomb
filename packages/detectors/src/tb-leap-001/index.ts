import { Finding, createFindingId, createModuleNodeId } from '@rehan-shashi/timebomb-schema';
import { splitLines } from '@rehan-shashi/timebomb-parsers';
import { Detector, DetectorContext } from '../types.js';

export class LeapYearDetector implements Detector {
  public readonly id = 'TB-LEAP-001';
  public readonly name = 'Leap Year Sensitivity';
  public readonly defaultConfidence = 'heuristic' as const;

  public detect(context: DetectorContext): Finding[] {
    const findings: Finding[] = [];
    const maxLineLength = context.config?.limits?.maxLineLength ?? 20000;
    const leapRegex =
      /(?:365\s*\*\s*24\s*\*\s*3600|365\s*\*\s*86400|['"]02-29['"]|['"]20\d\d-02-29['"]|\byear\s*%\s*4\s*===\s*0(?!\s*&&))/;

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
        const match = line.match(leapRegex);

        if (match) {
          const lineNum = i + 1;
          const nodeId = createModuleNodeId(file.path);
          const findingId = createFindingId(this.id, nodeId, file.path, lineNum);

          findings.push({
            id: findingId,
            detectorId: this.id,
            nodeId,
            detonatesAt: null,
            daysRemaining: null,
            severity: 'low',
            confidence: this.defaultConfidence,
            status: 'unknown',
            evidence: [
              {
                file: file.path,
                startLine: lineNum,
                endLine: lineNum,
                snippet: line.trim(),
                message: `Hardcoded 365-day year calculation, incomplete modulo-4 rule, or Feb-29 assumption detected, vulnerable to leap-year anomalies (e.g., 2100 is non-leap).`,
              },
            ],
            remediation: {
              suggestion:
                'Use calendar-aware year-addition methods or full Gregorian leap-year rules (divisible by 4, except 100 unless 400).',
              docsUrl: 'https://docs.timebomb.dev/detectors/TB-LEAP-001',
            },
          });
        }
      }
    }

    return findings;
  }
}
