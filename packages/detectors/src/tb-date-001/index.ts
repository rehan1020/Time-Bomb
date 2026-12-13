import {
  Finding,
  FindingStatus,
  computeDaysRemaining,
  createFindingId,
  createModuleNodeId,
} from '@rehan-shashi/timebomb-schema';
import {
  formatUtcIso,
  isValidCalendarDate,
  parseCalendarDate,
  toUtcMs,
} from '@rehan-shashi/timebomb-core';
import { splitLines } from '@rehan-shashi/timebomb-parsers';
import { Detector, DetectorContext } from '../types.js';

const GO_MONTHS: Record<string, number> = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
};

function isCommentOrIgnoreLine(trimmed: string): boolean {
  if (!trimmed) return true;
  if (
    trimmed.startsWith('//') ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('*') ||
    trimmed.startsWith('/*')
  ) {
    return true;
  }
  if (/\bcopyright\b/i.test(trimmed)) return true;
  if (/\b(?:changelog|release\s+notes)\b/i.test(trimmed)) return true;
  if (/^\s*v?\d{4}\.\d{1,2}\.\d{1,2}\b/.test(trimmed)) return true;
  return false;
}

export class DateCutoffDetector implements Detector {
  public readonly id = 'TB-DATE-001';
  public readonly name = 'Hardcoded Date Cutoff in Conditional';
  public readonly defaultConfidence = 'heuristic' as const;

  public detect(context: DetectorContext): Finding[] {
    const findings: Finding[] = [];
    const maxLineLength = context.config?.limits?.maxLineLength ?? 20000;
    const nowMs = context.clock.nowMs();

    const dateComparisonRegex =
      /(<|>|<=|>=)\s*(?:new\s+Date\s*\(\s*)?['"`](\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)?)['"`]\s*\)?/g;
    const constDateAssignRegex =
      /\b(?:const|let|var)\s+([A-Z_][A-Z0-9_]{1,}|[a-zA-Z_]\w*Cutoff\w*|[a-zA-Z_]\w*Date\w*)\s*=\s*['"`](\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)?)['"`]/g;
    const varComparisonRegex =
      /\b(?:now|currentDate|today|clock)\s*(<|>|<=|>=)\s*([A-Za-z_][A-Za-z0-9_]*)\b/g;

    const dateUtcRegex = /\bDate\.UTC\s*\(\s*(\d{4})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})/g;
    const pyDatetimeRegex =
      /\bdatetime(?:\.date|\.datetime)?\s*\(\s*(\d{4})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})/g;
    const javaLocalDateRegex = /\bLocalDate\.of\s*\(\s*(\d{4})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})/g;
    const goTimeDateRegex =
      /\btime\.Date\s*\(\s*(\d{4})\s*,\s*(?:time\.)?([A-Za-z]+|\d{1,2})\s*,\s*(\d{1,2})/g;

    for (const file of context.files) {
      if (
        file.language !== 'typescript' &&
        file.language !== 'javascript' &&
        file.language !== 'python' &&
        !file.path.endsWith('.go') &&
        !file.path.endsWith('.java')
      ) {
        continue;
      }

      const { lines } = splitLines(file.content);

      // Same-file 1-hop constant map for literal dates
      const constDates = new Map<string, string>();
      for (const line of lines) {
        if (line.length > maxLineLength) continue;
        constDateAssignRegex.lastIndex = 0;
        let cm: RegExpExecArray | null;
        while ((cm = constDateAssignRegex.exec(line)) !== null) {
          if (cm[1] && cm[2]) {
            constDates.set(cm[1], cm[2]);
          }
        }
      }

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        if (line.length > maxLineLength) continue;
        const trimmed = line.trim();
        if (isCommentOrIgnoreLine(trimmed)) continue;

        const lineNum = i + 1;
        const seenOnLine = new Set<string>();

        const emitDateFinding = (
          rawLabel: string,
          utcMs: number,
          targetIso: string,
          op?: string,
        ) => {
          const dedupKey = `${lineNum}:${targetIso}`;
          if (seenOnLine.has(dedupKey)) return;
          seenOnLine.add(dedupKey);

          const daysRemaining = computeDaysRemaining(utcMs, nowMs);
          let status: FindingStatus;
          if (utcMs <= nowMs && (op === '>=' || op === '>')) {
            status = 'already-triggered-cutoff';
          } else if (utcMs <= nowMs) {
            status = 'expired';
          } else {
            status = 'upcoming';
          }

          const nodeId = createModuleNodeId(file.path);
          const findingId = createFindingId(this.id, nodeId, file.path, lineNum, targetIso);

          findings.push({
            id: findingId,
            detectorId: this.id,
            nodeId,
            detonatesAt: targetIso,
            daysRemaining,
            severity:
              status === 'already-triggered-cutoff'
                ? 'medium'
                : daysRemaining <= 0
                  ? 'critical'
                  : daysRemaining <= 30
                    ? 'high'
                    : 'medium',
            confidence: this.defaultConfidence,
            status,
            evidence: [
              {
                file: file.path,
                startLine: lineNum,
                endLine: lineNum,
                snippet: trimmed,
                message: `Conditional logic contains hardcoded date boundary comparing against "${rawLabel}".`,
              },
            ],
            remediation: {
              suggestion:
                'Refactor hardcoded date cutoff to use a dynamic feature flag or configuration setting.',
              docsUrl: 'https://docs.timebomb.dev/detectors/TB-DATE-001',
            },
          });
        };

        // 1. Direct literal comparisons
        dateComparisonRegex.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = dateComparisonRegex.exec(line)) !== null) {
          const op = match[1] ?? '';
          const rawDate = match[2] ?? '';
          const parsed = parseCalendarDate(rawDate, { role: 'start' });
          if (!parsed.ok) continue;
          emitDateFinding(rawDate, parsed.utcMs, parsed.iso, op);
        }

        // 2. 1-hop constant propagation comparisons (e.g. now < CUTOFF)
        varComparisonRegex.lastIndex = 0;
        while ((match = varComparisonRegex.exec(line)) !== null) {
          const op = match[1] ?? '';
          const ident = match[2] ?? '';
          const resolvedRaw = constDates.get(ident);
          if (!resolvedRaw) continue;
          const parsed = parseCalendarDate(resolvedRaw, { role: 'start' });
          if (!parsed.ok) continue;
          emitDateFinding(`${ident}=${resolvedRaw}`, parsed.utcMs, parsed.iso, op);
        }

        // 3. Date.UTC(year, month0, day)
        dateUtcRegex.lastIndex = 0;
        while ((match = dateUtcRegex.exec(line)) !== null) {
          const year = Number(match[1]);
          const month = Number(match[2]) + 1;
          const day = Number(match[3]);
          if (!isValidCalendarDate(year, month, day)) continue;
          const utcMs = toUtcMs(year, month, day, 0, 0, 0, 0);
          emitDateFinding(match[0], utcMs, formatUtcIso(utcMs));
        }

        // 4. Python datetime(y, m, d) / Java LocalDate.of(y, m, d)
        for (const re of [pyDatetimeRegex, javaLocalDateRegex]) {
          re.lastIndex = 0;
          while ((match = re.exec(line)) !== null) {
            const year = Number(match[1]);
            const month = Number(match[2]);
            const day = Number(match[3]);
            if (!isValidCalendarDate(year, month, day)) continue;
            const utcMs = toUtcMs(year, month, day, 0, 0, 0, 0);
            emitDateFinding(match[0], utcMs, formatUtcIso(utcMs));
          }
        }

        // 5. Go time.Date(y, month, d, ...)
        goTimeDateRegex.lastIndex = 0;
        while ((match = goTimeDateRegex.exec(line)) !== null) {
          const year = Number(match[1]);
          const monRaw = match[2]!.toLowerCase();
          const month = GO_MONTHS[monRaw] ?? Number(monRaw);
          const day = Number(match[3]);
          if (!isValidCalendarDate(year, month, day)) continue;
          const utcMs = toUtcMs(year, month, day, 0, 0, 0, 0);
          emitDateFinding(match[0], utcMs, formatUtcIso(utcMs));
        }
      }
    }

    return findings;
  }
}
