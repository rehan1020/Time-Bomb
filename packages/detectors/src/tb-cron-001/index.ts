import {
  Finding,
  createFindingId,
  createCronNodeId,
  createModuleNodeId,
} from '@rehan-shashi/timebomb-schema';
import {
  isLocalTimeAffectedByDst,
  findNextDstTransition,
  VENDORED_DST_ZONES,
} from '@rehan-shashi/timebomb-core';
import { splitLines } from '@rehan-shashi/timebomb-parsers';
import { Detector, DetectorContext } from '../types.js';

const MONTH_ALIASES: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function expandFieldValues(
  raw: string,
  min: number,
  max: number,
  aliases?: Record<string, number>,
): number[] {
  const tokens = raw.split(',');
  const out = new Set<number>();

  for (const tok of tokens) {
    const t = tok.trim().toLowerCase();
    if (!t || t === '?' || t === 'l' || t.includes('w') || t.includes('#')) {
      continue;
    }
    const [rangePart, stepPart] = t.split('/');
    const step = stepPart ? Number(stepPart) : 1;
    if (!Number.isInteger(step) || step <= 0) continue;

    if (rangePart === '*') {
      for (let v = min; v <= max; v += step) out.add(v);
      continue;
    }

    const dashIdx = rangePart!.indexOf('-');
    if (dashIdx !== -1) {
      const aStr = rangePart!.slice(0, dashIdx);
      const bStr = rangePart!.slice(dashIdx + 1);
      const a = aliases?.[aStr] ?? Number(aStr);
      const b = aliases?.[bStr] ?? Number(bStr);
      if (Number.isInteger(a) && Number.isInteger(b) && a >= min && b <= max && a <= b) {
        for (let v = a; v <= b; v += step) out.add(v);
      }
      continue;
    }

    const single = aliases?.[rangePart!] ?? Number(rangePart);
    if (Number.isInteger(single) && single >= min && single <= max) {
      out.add(single);
    }
  }
  return [...out];
}

function getMaxDaysInMonth(mon: number): number {
  if (mon === 2) return 29;
  if (mon === 4 || mon === 6 || mon === 9 || mon === 11) return 30;
  return 31;
}

export class CronDetector implements Detector {
  public readonly id = 'TB-CRON-001';
  public readonly name = 'Nonexistent Scheduled Date & Dialect Hazards in Cron';
  public readonly defaultConfidence = 'heuristic' as const;

  public detect(context: DetectorContext): Finding[] {
    const findings: Finding[] = [];
    const maxLineLength = context.config?.limits?.maxLineLength ?? 20000;
    const nowMs = context.clock.nowMs();

    const cronRegex =
      /(?:cron|schedule|CRON_SPEC)\s*(?::|=|\.schedule\(|\.cron\()\s*['"`]([^'"`\r\n]+)['"`]|-\s*cron:\s*['"]?([^'"\r\n#]+)['"]?/gi;

    for (const file of context.files) {
      const { lines } = splitLines(file.content);
      const isGha = file.path.includes('.github/workflows');
      const isK8sCronJob =
        (file.language === 'yaml' || file.path.endsWith('.yml') || file.path.endsWith('.yaml')) &&
        /\bkind\s*:\s*CronJob\b/.test(file.content);

      // Extract optional CronJob / CRON_TZ timezone
      let fileTz: string | undefined;
      for (const l of lines) {
        const tzMatch = l.match(
          /(?:timeZone|CRON_TZ)\s*[:=]\s*['"]?([A-Za-z_]+\/[A-Za-z_]+|UTC|Etc\/UTC)['"]?/,
        );
        if (tzMatch) {
          fileTz = tzMatch[1];
          break;
        }
      }

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        if (line.length > maxLineLength) {
          continue;
        }
        cronRegex.lastIndex = 0;
        let match: RegExpExecArray | null;

        while ((match = cronRegex.exec(line)) !== null) {
          const rawExpr = (match[1] ?? match[2] ?? '').trim();
          if (!rawExpr) continue;
          const lineNum = i + 1;

          // Handle @macros cleanly
          if (rawExpr.startsWith('@')) {
            const macro = rawExpr.toLowerCase();
            if (macro === '@reboot') {
              continue; // Startup trigger, not periodic wall-clock hazard
            }
            const validMacros = [
              '@yearly',
              '@annually',
              '@monthly',
              '@weekly',
              '@daily',
              '@midnight',
              '@hourly',
            ];
            if (!validMacros.includes(macro)) {
              context.diagnostics?.push({
                code: 'CRON_AMBIGUOUS_DIALECT',
                message: `Unrecognized cron macro "${rawExpr}" in ${file.path}:${lineNum}`,
                file: file.path,
                line: lineNum,
                severity: 'warning',
              });
            }
            continue;
          }

          // AWS EventBridge wrapper `cron(m h dom mon dow year)`
          const ebWrapper = rawExpr.match(/^cron\(([^)]+)\)$/i);
          const fields = (ebWrapper ? ebWrapper[1]! : rawExpr).split(/\s+/).filter(Boolean);

          // Dialect classification & ambiguity check
          let dialect:
            'github-actions' | 'k8s-cronjob' | 'aws-eventbridge' | 'quartz' | 'classic-5';
          let minField: string;
          let hourField: string;
          let domField: string;
          let monField: string;
          let dowField: string;

          if (isGha) {
            if (fields.length !== 5 || rawExpr.includes('?')) {
              context.diagnostics?.push({
                code: 'CRON_AMBIGUOUS_DIALECT',
                message: `GitHub Actions requires strict 5-field UTC cron without '?'; got "${rawExpr}"`,
                file: file.path,
                line: lineNum,
                severity: 'warning',
              });
              continue;
            }
            dialect = 'github-actions';
            [minField, hourField, domField, monField, dowField] = fields as [
              string,
              string,
              string,
              string,
              string,
            ];
          } else if (ebWrapper) {
            if (fields.length !== 6) {
              context.diagnostics?.push({
                code: 'CRON_AMBIGUOUS_DIALECT',
                message: `AWS EventBridge cron() requires 6 fields; got ${fields.length} in "${rawExpr}"`,
                file: file.path,
                line: lineNum,
                severity: 'warning',
              });
              continue;
            }
            dialect = 'aws-eventbridge';
            [minField, hourField, domField, monField, dowField] = fields as [
              string,
              string,
              string,
              string,
              string,
              string,
            ];
          } else if (isK8sCronJob) {
            if (fields.length !== 5) {
              context.diagnostics?.push({
                code: 'CRON_AMBIGUOUS_DIALECT',
                message: `Kubernetes CronJob expects 5 fields; got ${fields.length} in "${rawExpr}"`,
                file: file.path,
                line: lineNum,
                severity: 'warning',
              });
              continue;
            }
            dialect = 'k8s-cronjob';
            [minField, hourField, domField, monField, dowField] = fields as [
              string,
              string,
              string,
              string,
              string,
            ];
          } else if (fields.length === 5) {
            if (rawExpr.includes('?')) {
              context.diagnostics?.push({
                code: 'CRON_AMBIGUOUS_DIALECT',
                message: `5-field cron expression "${rawExpr}" uses '?' without Quartz/EventBridge dialect context`,
                file: file.path,
                line: lineNum,
                severity: 'warning',
              });
              continue;
            }
            dialect = 'classic-5';
            [minField, hourField, domField, monField, dowField] = fields as [
              string,
              string,
              string,
              string,
              string,
            ];
          } else if (fields.length === 6) {
            // Ambiguity: is 6-field expression Quartz (sec min hr dom mon dow) OR EventBridge (min hr dom mon dow year)?
            const looksYearLast = /^\d{4}$/.test(fields[5]!);
            const hasQuartzSecMarkers =
              fields.length === 6 &&
              !looksYearLast &&
              (rawExpr.includes('?') ||
                rawExpr.includes('#') ||
                rawExpr.includes('L') ||
                rawExpr.includes('W'));
            if (looksYearLast || (!hasQuartzSecMarkers && rawExpr.includes('?'))) {
              context.diagnostics?.push({
                code: 'CRON_AMBIGUOUS_DIALECT',
                message: `6-field cron "${rawExpr}" is ambiguous between Quartz (sec..dow) and AWS EventBridge (min..year); specify context explicitly`,
                file: file.path,
                line: lineNum,
                severity: 'warning',
              });
              continue;
            }
            if (!rawExpr.includes('?') && !hasQuartzSecMarkers) {
              context.diagnostics?.push({
                code: 'CRON_AMBIGUOUS_DIALECT',
                message: `6-field cron "${rawExpr}" without Quartz '?'/'L'/'W'/'#' markers has ambiguous dialect`,
                file: file.path,
                line: lineNum,
                severity: 'warning',
              });
              continue;
            }
            dialect = 'quartz';
            minField = fields[1]!;
            hourField = fields[2]!;
            domField = fields[3]!;
            monField = fields[4]!;
            dowField = fields[5]!;
          } else if (fields.length === 7) {
            dialect = 'quartz';
            minField = fields[1]!;
            hourField = fields[2]!;
            domField = fields[3]!;
            monField = fields[4]!;
            dowField = fields[5]!;
          } else {
            continue;
          }

          const emitCronFinding = (
            severity: 'high' | 'medium',
            message: string,
            suggestion: string,
          ) => {
            const nodeId = isGha
              ? createCronNodeId(file.path, rawExpr)
              : createModuleNodeId(file.path);
            const findingId = createFindingId(this.id, nodeId, file.path, lineNum);
            findings.push({
              id: findingId,
              detectorId: this.id,
              nodeId,
              detonatesAt: null,
              daysRemaining: null,
              severity,
              confidence: this.defaultConfidence,
              status: 'unknown',
              evidence: [
                {
                  file: file.path,
                  startLine: lineNum,
                  endLine: lineNum,
                  snippet: line.trim(),
                  message,
                },
              ],
              remediation: {
                suggestion,
                docsUrl: 'https://docs.timebomb.dev/detectors/TB-CRON-001',
              },
            });
          };

          // 1. Impossible DOW#N (> 5)
          const hashMatch = dowField.match(/#(\d+)/);
          if (hashMatch && Number(hashMatch[1]) > 5) {
            emitCronFinding(
              'high',
              `Cron (${dialect}) specifies nth-weekday "#${hashMatch[1]}" which never exists in any calendar month.`,
              'Use a weekday occurrence #1 through #5 or L for last.',
            );
            continue;
          }

          // 2. Calendar date reachability across DOM + Month fields
          const domWild = domField === '*' || domField === '?';
          const monWild = monField === '*';
          if (!domWild && !monWild) {
            const domVals = expandFieldValues(domField, 1, 31);
            const monVals = expandFieldValues(monField, 1, 12, MONTH_ALIASES);

            if (domVals.length > 0 && monVals.length > 0) {
              const impossiblePairs: string[] = [];
              let onlyLeapDay = true;
              let anyPossible = false;

              for (const m of monVals) {
                const maxD = getMaxDaysInMonth(m);
                for (const d of domVals) {
                  if (d > maxD) {
                    impossiblePairs.push(`${d}/${m}`);
                  } else {
                    anyPossible = true;
                    if (!(m === 2 && d === 29)) {
                      onlyLeapDay = false;
                    }
                  }
                }
              }

              if (!anyPossible && impossiblePairs.length > 0) {
                emitCronFinding(
                  'high',
                  `Cron (${dialect}) "${rawExpr}" schedules on nonexistent calendar day ${domField} in month ${monField} which never exists on the calendar (never fires).`,
                  'Adjust cron schedule to a valid day (e.g. day 1 or 28/30) to avoid missed triggers.',
                );
                continue;
              }

              if (anyPossible && onlyLeapDay) {
                emitCronFinding(
                  'medium',
                  `Cron (${dialect}) "${rawExpr}" fires only on leap-day Feb 29 (skips 2100 as non-leap; DOM/DOW OR semantics in Vixie/GHA may differ).`,
                  'Verify whether quadrennial leap-day execution is intentional.',
                );
                continue;
              }
            }
          }

          // 3. Timezone-aware CronJob local DST gap / overlap detection (ADR 006 vendored table)
          if (fileTz && (VENDORED_DST_ZONES as readonly string[]).includes(fileTz)) {
            const hours = expandFieldValues(hourField, 0, 23);
            for (const h of hours) {
              const dstEffect = isLocalTimeAffectedByDst(fileTz, h);
              if (dstEffect) {
                const nextT = findNextDstTransition(fileTz, nowMs);
                emitCronFinding(
                  'medium',
                  `CronJob (${dialect}, TZ=${fileTz}) runs at ${String(h).padStart(2, '0')}:${minField.padStart(2, '0')} which hits a DST ${dstEffect} (skipped or double-fired trigger${nextT ? `; next transition ${nextT.utcIso}` : ''}).`,
                  'Schedule CronJobs in UTC or avoid local 01:00-03:00 DST transition hours.',
                );
                break;
              }
            }
          }
        }
      }
    }

    return findings;
  }
}
