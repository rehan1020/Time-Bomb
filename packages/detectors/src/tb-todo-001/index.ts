import {
  Finding,
  FindingStatus,
  computeDaysRemaining,
  createFindingId,
  createModuleNodeId,
} from '@rehan-shashi/timebomb-schema';
import { parseCalendarDate } from '@rehan-shashi/timebomb-core';
import { splitLines } from '@rehan-shashi/timebomb-parsers';
import { Detector, DetectorContext } from '../types.js';

export class TodoDetector implements Detector {
  public readonly id = 'TB-TODO-001';
  public readonly name = 'Temporal Comment Marker';
  public readonly defaultConfidence = 'heuristic' as const;

  public detect(context: DetectorContext): Finding[] {
    const findings: Finding[] = [];
    const maxLineLength = context.config?.limits?.maxLineLength ?? 20000;
    const nowMs = context.clock.nowMs();
    const todoRegex =
      /\b(?:TODO|FIXME)\s*\(\s*(\d{4}(?:-\d{2}(?:-\d{2})?)?)(?:\s*:\s*([^)]*))?\s*\)/i;

    for (const file of context.files) {
      const { lines } = splitLines(file.content);

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        if (line.length > maxLineLength) {
          continue;
        }
        const match = line.match(todoRegex);

        if (match) {
          const lineNum = i + 1;
          const rawDate = match[1] ?? '';
          const note = match[2]?.trim();

          const normalizedRaw =
            rawDate.length === 4
              ? `${rawDate}-01-01`
              : rawDate.length === 7
                ? `${rawDate}-01`
                : rawDate;

          const parsed = parseCalendarDate(normalizedRaw, { role: 'start' });
          if (!parsed.ok) {
            continue;
          }

          const daysRemaining = computeDaysRemaining(parsed.utcMs, nowMs);
          const isExpired = parsed.utcMs <= nowMs;
          const status: FindingStatus = isExpired ? 'expired' : 'upcoming';

          const nodeId = createModuleNodeId(file.path);
          const findingId = createFindingId(this.id, nodeId, file.path, lineNum, parsed.iso);

          findings.push({
            id: findingId,
            detectorId: this.id,
            nodeId,
            detonatesAt: parsed.iso,
            daysRemaining,
            severity: isExpired ? 'high' : daysRemaining <= 30 ? 'medium' : 'low',
            confidence: this.defaultConfidence,
            status,
            evidence: [
              {
                file: file.path,
                startLine: lineNum,
                endLine: lineNum,
                snippet: line.trim(),
                message: `Temporal comment marker set for ${rawDate}${note ? ` ("${note}")` : ''} ${
                  isExpired ? 'has expired' : `expires in ${daysRemaining} days`
                }`,
              },
            ],
            remediation: {
              suggestion: `Address the pending work flagged by "${match[0]}".`,
              docsUrl: 'https://docs.timebomb.dev/detectors/TB-TODO-001',
            },
          });
        }
      }
    }

    return findings;
  }
}
