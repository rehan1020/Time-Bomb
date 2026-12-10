import { Finding, createFindingId, createCronNodeId, createModuleNodeId } from '@timebomb/schema';
import { splitLines } from '@timebomb/parsers';
import { Detector, DetectorContext } from '../types.js';

export class CronDetector implements Detector {
  public readonly id = 'TB-CRON-001';
  public readonly name = 'Nonexistent Scheduled Date in Cron';
  public readonly defaultConfidence = 'heuristic' as const;

  public detect(context: DetectorContext): Finding[] {
    const findings: Finding[] = [];
    const maxLineLength = context.config?.limits?.maxLineLength ?? 20000;
    const cronRegex =
      /(?:cron|schedule)(?::|\.schedule\(|\.cron\()?\s*['"]?([0-9*,/-]+)\s+([0-9*,/-]+)\s+([0-9*,/-]+)\s+([0-9*,/-]+)\s+([0-9*,/-]+)['"]?/gi;

    for (const file of context.files) {
      const { lines } = splitLines(file.content);

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        if (line.length > maxLineLength) {
          continue;
        }
        cronRegex.lastIndex = 0;
        let match: RegExpExecArray | null;

        while ((match = cronRegex.exec(line)) !== null) {
          const [fullMatch, , , dom, mon] = match;
          const lineNum = i + 1;

          // Check if day-of-month is 31 and month is 2, 4, 6, 9, 11 (months without 31 days)
          const isDom31 = dom === '31';
          const non31Months = ['2', '4', '6', '9', '11'];
          const isFeb = mon === '2' || mon?.toLowerCase() === 'feb';
          const isFeb30or31 = isFeb && (dom === '30' || dom === '31');
          const isMonthWithout31 = non31Months.includes(mon ?? '');

          if (isFeb30or31 || (isDom31 && isMonthWithout31)) {
            const cronExpr = `${match[1]} ${match[2]} ${match[3]} ${match[4]} ${match[5]}`;
            const nodeId = file.path.includes('.github/workflows')
              ? createCronNodeId(file.path, cronExpr)
              : createModuleNodeId(file.path);
            const findingId = createFindingId(this.id, nodeId, file.path, lineNum);

            findings.push({
              id: findingId,
              detectorId: this.id,
              nodeId,
              detonatesAt: null,
              daysRemaining: null,
              severity: 'high',
              confidence: this.defaultConfidence,
              evidence: [
                {
                  file: file.path,
                  startLine: lineNum,
                  endLine: lineNum,
                  snippet: line.trim(),
                  message: `Cron schedule "${fullMatch}" attempts to schedule on day ${dom} of month ${mon}, which never exists on the calendar.`,
                },
              ],
              remediation: {
                suggestion: `Adjust cron schedule to a valid day (e.g. day 1 or 28/30) to avoid missed triggers.`,
                docsUrl: 'https://docs.timebomb.dev/detectors/TB-CRON-001',
              },
            });
          }
        }
      }
    }

    return findings;
  }
}
