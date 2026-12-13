import {
  Finding,
  FindingStatus,
  computeDaysRemaining,
  createFindingId,
  createModuleNodeId,
} from '@rehan-shashi/timebomb-schema';
import { splitLines } from '@rehan-shashi/timebomb-parsers';
import { Detector, DetectorContext } from '../types.js';

const SIGNED_INT32_MAX_ISO = '2038-01-19T03:14:07.000Z';
const SIGNED_INT32_MAX_MS = Date.parse(SIGNED_INT32_MAX_ISO);

const UNSIGNED_INT32_MAX_ISO = '2106-02-07T06:28:15.000Z';
const UNSIGNED_INT32_MAX_MS = Date.parse(UNSIGNED_INT32_MAX_ISO);

const NTP_ERA_ROLLOVER_ISO = '2036-02-07T06:28:16.000Z';
const NTP_ERA_ROLLOVER_MS = Date.parse(NTP_ERA_ROLLOVER_ISO);

interface Y2038Match {
  label: string;
  detonatesAt: string | null;
  limitMs: number | null;
  severity: 'medium' | 'low';
}

export class Y2038Detector implements Detector {
  public readonly id = 'TB-Y2038-001';
  public readonly name = 'Year 2038 & Epoch Overflow Variants';
  public readonly defaultConfidence = 'heuristic' as const;
  public readonly detonatesAt = SIGNED_INT32_MAX_ISO;

  public detect(context: DetectorContext): Finding[] {
    const findings: Finding[] = [];
    const maxLineLength = context.config?.limits?.maxLineLength ?? 20000;
    const nowMs = context.clock.nowMs();

    // Linear-time anchored/keyword-prefixed patterns (never unanchored \w* prefixes)
    const ntpEraRegex = /\b(?:uint32_t\s+ntp_time|ntp_epoch|ntp32)\b/i;
    const unsignedUint32Regex = /\buint32_t\s+[a-zA-Z0-9_]*(?:time|epoch|ts|at)\b/i;
    const unsignedSqlRegex =
      /\b[a-zA-Z0-9_]*(?:at|time|ts|epoch)\s+(?:INT\s+UNSIGNED|UNSIGNED\s+INT)\b/i;
    const mysqlTsRegex = /\b[a-zA-Z0-9_]+_(?:at|time)\s+TIMESTAMP\b(?!\s+WITH)/i;
    const signedInt32Regex =
      /(?:(\b[a-zA-Z0-9]+_(?:at|time)\b|\b(?:timestamp|epoch|expires_at)\b)\s+(?:INT|INTEGER|INT4)\b|@db\.Int\b[^\r\n]*?\b(?:timestamp|expires_at)\b|\bint32_t\s+\w*(?:time|timestamp|epoch)\w*)/i;
    const cobolTwoDigitRegex = /(?:DATE[A-Z0-9_-]*\s+PIC\s+9\(6\)|\bYYMMDD\b)/;

    for (const file of context.files) {
      const { lines } = splitLines(file.content);

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        if (line.length > maxLineLength) {
          continue;
        }

        const hasNtp = line.includes('ntp') || line.includes('NTP');
        const hasUnsigned = line.includes('uint32_t') || /UNSIGNED/i.test(line);
        const hasTimestamp = /TIMESTAMP/i.test(line);
        const hasInt = /int/i.test(line);
        const hasCobol = line.includes('PIC') || line.includes('YYMMDD');

        if (!hasNtp && !hasUnsigned && !hasTimestamp && !hasInt && !hasCobol) {
          continue;
        }

        let detected: Y2038Match | null = null;
        let m: RegExpMatchArray | null = null;

        if (hasNtp && (m = line.match(ntpEraRegex))) {
          detected = {
            label: `NTP 32-bit era rollover (${m[0]})`,
            detonatesAt: NTP_ERA_ROLLOVER_ISO,
            limitMs: NTP_ERA_ROLLOVER_MS,
            severity: 'medium',
          };
        } else if (
          hasUnsigned &&
          (m = line.match(unsignedUint32Regex) ?? line.match(unsignedSqlRegex))
        ) {
          detected = {
            label: `unsigned 32-bit epoch overflow (${m[0]})`,
            detonatesAt: UNSIGNED_INT32_MAX_ISO,
            limitMs: UNSIGNED_INT32_MAX_MS,
            severity: 'low',
          };
        } else if (hasTimestamp && (m = line.match(mysqlTsRegex))) {
          detected = {
            label: `MySQL 32-bit TIMESTAMP range (${m[0]})`,
            detonatesAt: SIGNED_INT32_MAX_ISO,
            limitMs: SIGNED_INT32_MAX_MS,
            severity: 'medium',
          };
        } else if (hasInt && (m = line.match(signedInt32Regex))) {
          detected = {
            label: `signed 32-bit epoch overflow (${m[0]})`,
            detonatesAt: SIGNED_INT32_MAX_ISO,
            limitMs: SIGNED_INT32_MAX_MS,
            severity: 'medium',
          };
        } else if (hasCobol && (m = line.match(cobolTwoDigitRegex))) {
          detected = {
            label: `2-digit year COBOL/YYMMDD date format (${m[0]})`,
            detonatesAt: null,
            limitMs: null,
            severity: 'medium',
          };
        }

        if (!detected) continue;

        const lineNum = i + 1;
        const daysRemaining =
          detected.limitMs !== null ? computeDaysRemaining(detected.limitMs, nowMs) : null;
        const status: FindingStatus =
          daysRemaining === null ? 'unknown' : daysRemaining <= 0 ? 'expired' : 'upcoming';

        const nodeId = createModuleNodeId(file.path);
        const findingId = createFindingId(
          this.id,
          nodeId,
          file.path,
          lineNum,
          detected.detonatesAt ?? undefined,
        );

        findings.push({
          id: findingId,
          detectorId: this.id,
          nodeId,
          detonatesAt: detected.detonatesAt,
          daysRemaining,
          severity: detected.severity,
          confidence: this.defaultConfidence,
          status,
          evidence: [
            {
              file: file.path,
              startLine: lineNum,
              endLine: lineNum,
              snippet: line.trim(),
              message: `${detected.label}${
                detected.detonatesAt
                  ? ` overflows at UTC instant ${detected.detonatesAt}`
                  : ' lacks 4-digit century field'
              }.`,
            },
          ],
          remediation: {
            suggestion:
              'Migrate 32-bit integer or 2-digit-year timestamp representations to 64-bit integer (BIGINT / int64) or ISO-8601 UTC timestamps.',
            docsUrl: 'https://docs.timebomb.dev/detectors/TB-Y2038-001',
          },
        });
      }
    }

    return findings;
  }
}
