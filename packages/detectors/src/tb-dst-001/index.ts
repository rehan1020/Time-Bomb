import { Finding, createFindingId, createModuleNodeId } from '@rehan-shashi/timebomb-schema';
import { VENDORED_DST_ZONES, findNextDstTransition } from '@rehan-shashi/timebomb-core';
import { splitLines } from '@rehan-shashi/timebomb-parsers';
import { Detector, DetectorContext } from '../types.js';

export class DstSensitivityDetector implements Detector {
  public readonly id = 'TB-DST-001';
  public readonly name = 'DST Transition Sensitivity';
  public readonly defaultConfidence = 'heuristic' as const;

  public detect(context: DetectorContext): Finding[] {
    const findings: Finding[] = [];
    const maxLineLength = context.config?.limits?.maxLineLength ?? 20000;
    const nowMs = context.clock.nowMs();

    // Fixed 24h day arithmetic added to dates: 86400 * 1000, 86400000, 24 * 3600, or .addDays(1)
    const dstArithmeticRegex =
      /(?:\+\s*86400000|\+\s*\(?24\s*\*\s*60\s*\*\s*60\s*\*\s*1000\)?|\.addDays\s*\(\s*1\s*\))/;

    for (const file of context.files) {
      if (
        file.language !== 'typescript' &&
        file.language !== 'javascript' &&
        file.language !== 'python'
      ) {
        continue;
      }

      // Detect any documented IANA zone referenced in this file without calling host tz APIs
      let matchedZone: string | undefined;
      for (const z of VENDORED_DST_ZONES) {
        if (z !== 'UTC' && z !== 'Etc/UTC' && file.content.includes(z)) {
          matchedZone = z;
          break;
        }
      }
      const nextTransition = matchedZone ? findNextDstTransition(matchedZone, nowMs) : null;

      const { lines } = splitLines(file.content);

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        if (line.length > maxLineLength) {
          continue;
        }
        const match = line.match(dstArithmeticRegex);

        if (match) {
          const lineNum = i + 1;
          const nodeId = createModuleNodeId(file.path);
          const findingId = createFindingId(this.id, nodeId, file.path, lineNum);

          const zoneDetail = matchedZone
            ? ` (zone ${matchedZone}; next vendored DST ${nextTransition?.kind ?? 'transition'} at ${nextTransition?.utcIso ?? 'unknown'})`
            : '';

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
                message: `Fixed 86,400-second (24-hour) day arithmetic detected, which breaks during daylight saving time (23h or 25h days)${zoneDetail}.`,
              },
            ],
            remediation: {
              suggestion:
                'Use calendar-aware date arithmetic (e.g. Temporal, date-fns addDays, or luxon) instead of adding fixed milliseconds.',
              docsUrl: 'https://docs.timebomb.dev/detectors/TB-DST-001',
            },
          });
        }
      }
    }

    return findings;
  }
}
