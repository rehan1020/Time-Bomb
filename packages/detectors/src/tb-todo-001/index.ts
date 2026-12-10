import { Finding, createFindingId, createModuleNodeId } from '@timebomb/schema';
import { splitLines } from '@timebomb/parsers';
import { Detector, DetectorContext } from '../types.js';

export class TodoDetector implements Detector {
  public readonly id = 'TB-TODO-001';
  public readonly name = 'Temporal Comment Marker';
  public readonly defaultConfidence = 'heuristic' as const;

  public detect(context: DetectorContext): Finding[] {
    const findings: Finding[] = [];
    const maxLineLength = context.config?.limits?.maxLineLength ?? 20000;
    // Matches TODO(YYYY-MM-DD), FIXME(YYYY-MM-DD), TODO(YYYY), FIXME(YYYY)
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

          // Normalize date format
          let targetIso: string;
          if (rawDate.length === 4) {
            targetIso = `${rawDate}-01-01T00:00:00.000Z`;
          } else if (rawDate.length === 7) {
            targetIso = `${rawDate}-01T00:00:00.000Z`;
          } else {
            targetIso = `${rawDate}T00:00:00.000Z`;
          }

          const targetDate = new Date(targetIso);
          if (isNaN(targetDate.getTime())) {
            continue;
          }

          const diffMs = targetDate.getTime() - context.clock.nowMs();
          const daysRemaining = Math.floor(diffMs / (1000 * 60 * 60 * 24));
          const isExpired = daysRemaining <= 0;

          const nodeId = createModuleNodeId(file.path);
          const findingId = createFindingId(this.id, nodeId, file.path, lineNum, targetIso);

          findings.push({
            id: findingId,
            detectorId: this.id,
            nodeId,
            detonatesAt: targetIso,
            daysRemaining,
            severity: isExpired ? 'high' : daysRemaining <= 30 ? 'medium' : 'low',
            confidence: this.defaultConfidence,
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
