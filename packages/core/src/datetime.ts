/**
 * Locale-free, deterministic UTC calendar & date-time utilities (DET-3, R15).
 *
 * ZERO reliance on `new Date(string)` fallback parsing, host local timezone, or `Intl`.
 */

const ENGLISH_MONTHS: Record<string, number> = {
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

export interface CalendarDate {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
}

export interface ParsedDateSuccess {
  ok: true;
  utcMs: number;
  iso: string;
  confidence: 'exact' | 'heuristic';
  clamped?: boolean;
  reason?: undefined;
}

export interface ParsedDateFailure {
  ok: false;
  utcMs?: undefined;
  iso?: undefined;
  reason: string;
}

export type ParsedDateResult = ParsedDateSuccess | ParsedDateFailure;

export interface ParseDateOptions {
  /** 'start' -> 00:00:00.000Z, 'end' -> 23:59:59.999Z for date-only inputs */
  role?: 'start' | 'end';
  /** Reject ambiguous DD/MM/YYYY vs MM/DD/YYYY unless a day component > 12 disambiguates */
  allowAmbiguous?: boolean;
  /** Clamp 23:59:60 leap seconds to 23:59:59.999Z instead of rejecting */
  allowLeapSecondClamp?: boolean;
  /** Allow 2-digit year parsing using 00-69 => 2000-2069, 70-99 => 1970-1999 pivot (heuristic) */
  allowTwoDigitYear?: boolean;
}

export function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

export function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 1:
    case 3:
    case 5:
    case 7:
    case 8:
    case 10:
    case 12:
      return 31;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    case 2:
      return isLeapYear(year) ? 29 : 28;
    default:
      return 0;
  }
}

export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (year < 0 || year > 9999 || month < 1 || month > 12 || day < 1) {
    return false;
  }
  return day <= daysInMonth(year, month);
}

/**
 * Converts UTC calendar fields to epoch milliseconds cleanly (avoiding JS 0..99 -> 1900..1999 quirk).
 */
export function toUtcMs(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  ms = 0,
): number {
  const d = new Date(0);
  d.setUTCFullYear(year, month - 1, day);
  d.setUTCHours(hour, minute, second, ms);
  return d.getTime();
}

export function formatUtcIso(utcMs: number): string {
  return new Date(utcMs).toISOString();
}

export function addYearsClamped(
  year: number,
  month: number,
  day: number,
  deltaYears: number,
): CalendarDate {
  const targetYear = year + deltaYears;
  const maxDay = daysInMonth(targetYear, month);
  return {
    year: targetYear,
    month,
    day: Math.min(day, maxDay),
  };
}

export function addMonthsClamped(
  year: number,
  month: number,
  day: number,
  deltaMonths: number,
): CalendarDate {
  const totalMonths = year * 12 + (month - 1) + deltaMonths;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (((totalMonths % 12) + 12) % 12) + 1;
  const maxDay = daysInMonth(targetYear, targetMonth);
  return {
    year: targetYear,
    month: targetMonth,
    day: Math.min(day, maxDay),
  };
}

/**
 * ISO 8601 week-numbering year (Thursday rule).
 */
export function isoWeekYear(year: number, month: number, day: number): number {
  const utcMs = toUtcMs(year, month, day, 0, 0, 0, 0);
  const d = new Date(utcMs);
  const dayNum = d.getUTCDay() || 7; // Monday=1 .. Sunday=7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  return d.getUTCFullYear();
}

/**
 * Strict validator for `--now` clock inputs.
 * Accepts ONLY:
 * - Date-only `YYYY-MM-DD` (interpreted as `YYYY-MM-DDT00:00:00.000Z`)
 * - Full ISO-8601 timestamp with explicit `Z` or `±HH:MM` / `±HHMM` offset.
 */
export function parseStrictIsoInstant(raw: string): ParsedDateResult {
  const trimmed = raw.trim();

  // 1. Date-only YYYY-MM-DD
  const dateOnly = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    if (!isValidCalendarDate(year, month, day)) {
      return { ok: false, reason: 'invalid_calendar_date' };
    }
    const utcMs = toUtcMs(year, month, day, 0, 0, 0, 0);
    return { ok: true, utcMs, iso: formatUtcIso(utcMs), confidence: 'exact' };
  }

  // 2. Full ISO-8601 with explicit Z or numeric offset
  const isoFull = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3})\d*)?(Z|([+-])(\d{2}):?(\d{2}))$/,
  );
  if (!isoFull) {
    return { ok: false, reason: 'invalid_now_format' };
  }

  const year = Number(isoFull[1]);
  const month = Number(isoFull[2]);
  const day = Number(isoFull[3]);
  const hour = Number(isoFull[4]);
  const minute = Number(isoFull[5]);
  const second = Number(isoFull[6]);
  const msStr = isoFull[7] ? isoFull[7].padEnd(3, '0') : '0';
  const ms = Number(msStr);

  if (!isValidCalendarDate(year, month, day)) {
    return { ok: false, reason: 'invalid_calendar_date' };
  }
  if (hour > 23 || minute > 59 || second > 59) {
    return { ok: false, reason: 'invalid_time_component' };
  }

  let offsetMs = 0;
  if (isoFull[8] !== 'Z') {
    const sign = isoFull[9] === '-' ? -1 : 1;
    const offH = Number(isoFull[10]);
    const offM = Number(isoFull[11]);
    if (offH > 23 || offM > 59) {
      return { ok: false, reason: 'invalid_timezone_offset' };
    }
    offsetMs = sign * (offH * 60 + offM) * 60_000;
  }

  const utcMs = toUtcMs(year, month, day, hour, minute, second, ms) - offsetMs;
  return { ok: true, utcMs, iso: formatUtcIso(utcMs), confidence: 'exact' };
}

/**
 * In-repo, locale-free multi-format date parser (ISO-8601, RFC 2822/HTTP, OpenSSL, numeric slash).
 */
export function parseCalendarDate(raw: string, options: ParseDateOptions = {}): ParsedDateResult {
  const role = options.role ?? 'start';
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, reason: 'empty_date' };
  }

  // 1. ISO date-only YYYY-MM-DD
  const isoDateOnly = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDateOnly) {
    const year = Number(isoDateOnly[1]);
    const month = Number(isoDateOnly[2]);
    const day = Number(isoDateOnly[3]);
    if (!isValidCalendarDate(year, month, day)) {
      return { ok: false, reason: 'invalid_calendar_date' };
    }
    const utcMs =
      role === 'end'
        ? toUtcMs(year, month, day, 23, 59, 59, 999)
        : toUtcMs(year, month, day, 0, 0, 0, 0);
    return { ok: true, utcMs, iso: formatUtcIso(utcMs), confidence: 'exact' };
  }

  // 2. ISO full timestamp YYYY-MM-DD[T ]HH:MM:SS(.sss)?(Z|offset)?
  const isoTs = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3})\d*)?(Z|([+-])(\d{2}):?(\d{2}))?$/,
  );
  if (isoTs) {
    const year = Number(isoTs[1]);
    const month = Number(isoTs[2]);
    const day = Number(isoTs[3]);
    const hour = Number(isoTs[4]);
    let minute = Number(isoTs[5]);
    let second = Number(isoTs[6]);
    let ms = isoTs[7] ? Number(isoTs[7].padEnd(3, '0')) : 0;
    let clamped = false;

    if (!isValidCalendarDate(year, month, day)) {
      return { ok: false, reason: 'invalid_calendar_date' };
    }
    if (hour === 23 && minute === 59 && second === 60) {
      if (!options.allowLeapSecondClamp) {
        return { ok: false, reason: 'leap_second' };
      }
      second = 59;
      ms = 999;
      clamped = true;
    } else if (hour > 23 || minute > 59 || second > 59) {
      return { ok: false, reason: 'invalid_time_component' };
    }

    let offsetMs = 0;
    if (isoTs[8] && isoTs[8] !== 'Z') {
      const sign = isoTs[9] === '-' ? -1 : 1;
      const offH = Number(isoTs[10]);
      const offM = Number(isoTs[11]);
      if (offH > 23 || offM > 59) {
        return { ok: false, reason: 'invalid_timezone_offset' };
      }
      offsetMs = sign * (offH * 60 + offM) * 60_000;
    }
    const utcMs = toUtcMs(year, month, day, hour, minute, second, ms) - offsetMs;
    return {
      ok: true,
      utcMs,
      iso: formatUtcIso(utcMs),
      confidence: isoTs[8] ? 'exact' : 'heuristic',
      ...(clamped ? { clamped: true } : {}),
    };
  }

  // 3. OpenSSL style: "Dec  9 07:05:13 2026 GMT" or "Dec  9 07:05:13 2026 UTC"
  const opensslMatch = trimmed.match(
    /^([A-Za-z]{3})\s+(\d{1,2})\s+(\d{2}):(\d{2}):(\d{2})\s+(\d{4})(?:\s+(GMT|UTC))?$/,
  );
  if (opensslMatch) {
    const mon = ENGLISH_MONTHS[opensslMatch[1]!.toLowerCase()];
    const day = Number(opensslMatch[2]);
    const hour = Number(opensslMatch[3]);
    let second = Number(opensslMatch[5]);
    const minute = Number(opensslMatch[4]);
    const year = Number(opensslMatch[6]);
    let ms = 0;
    let clamped = false;
    if (!mon || !isValidCalendarDate(year, mon, day)) {
      return { ok: false, reason: 'invalid_calendar_date' };
    }
    if (hour === 23 && minute === 59 && second === 60) {
      if (!options.allowLeapSecondClamp) return { ok: false, reason: 'leap_second' };
      second = 59;
      ms = 999;
      clamped = true;
    } else if (hour > 23 || minute > 59 || second > 59) {
      return { ok: false, reason: 'invalid_time_component' };
    }
    const utcMs = toUtcMs(year, mon, day, hour, minute, second, ms);
    return {
      ok: true,
      utcMs,
      iso: formatUtcIso(utcMs),
      confidence: 'exact',
      ...(clamped ? { clamped: true } : {}),
    };
  }

  // 4. RFC 2822 / HTTP date: "[Mon, ]10 Dec 2026 07:05:13 GMT" (or ±HHMM)
  const rfcMatch = trimmed.match(
    /^(?:[A-Za-z]{3},\s*)?(\d{1,2})\s+([A-Za-z]{3})\s+(\d{2,4})\s+(\d{2}):(\d{2})(?::(\d{2}))?\s*(GMT|UTC|Z|[+-]\d{4})?$/,
  );
  if (rfcMatch) {
    const day = Number(rfcMatch[1]);
    const mon = ENGLISH_MONTHS[rfcMatch[2]!.toLowerCase()];
    const rawY = rfcMatch[3]!;
    let year = Number(rawY);
    let confidence: 'exact' | 'heuristic' = 'exact';
    if (rawY.length === 2) {
      if (!options.allowTwoDigitYear) {
        return { ok: false, reason: 'ambiguous_two_digit_year' };
      }
      year = year <= 69 ? 2000 + year : 1900 + year;
      confidence = 'heuristic';
    }
    const hour = Number(rfcMatch[4]);
    const minute = Number(rfcMatch[5]);
    let second = rfcMatch[6] ? Number(rfcMatch[6]) : 0;
    let ms = 0;
    let clamped = false;
    if (!mon || !isValidCalendarDate(year, mon, day)) {
      return { ok: false, reason: 'invalid_calendar_date' };
    }
    if (hour === 23 && minute === 59 && second === 60) {
      if (!options.allowLeapSecondClamp) return { ok: false, reason: 'leap_second' };
      second = 59;
      ms = 999;
      clamped = true;
    } else if (hour > 23 || minute > 59 || second > 59) {
      return { ok: false, reason: 'invalid_time_component' };
    }
    let offsetMs = 0;
    const tz = rfcMatch[7];
    if (tz && tz !== 'GMT' && tz !== 'UTC' && tz !== 'Z') {
      const sign = tz.startsWith('-') ? -1 : 1;
      const offH = Number(tz.slice(1, 3));
      const offM = Number(tz.slice(3, 5));
      if (offH > 23 || offM > 59) return { ok: false, reason: 'invalid_timezone_offset' };
      offsetMs = sign * (offH * 60 + offM) * 60_000;
    }
    const utcMs = toUtcMs(year, mon, day, hour, minute, second, ms) - offsetMs;
    return {
      ok: true,
      utcMs,
      iso: formatUtcIso(utcMs),
      confidence,
      ...(clamped ? { clamped: true } : {}),
    };
  }

  // 5. Numeric slash/dash dates: DD/MM/YYYY vs MM/DD/YYYY
  const slashMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (slashMatch) {
    const a = Number(slashMatch[1]);
    const b = Number(slashMatch[2]);
    const rawY = slashMatch[3]!;
    let year = Number(rawY);
    let confidence: 'exact' | 'heuristic' = 'exact';
    if (rawY.length === 2) {
      if (!options.allowTwoDigitYear) {
        return { ok: false, reason: 'ambiguous_two_digit_year' };
      }
      year = year <= 69 ? 2000 + year : 1900 + year;
      confidence = 'heuristic';
    }
    let month: number;
    let day: number;
    if (a > 12 && b <= 12) {
      day = a;
      month = b;
    } else if (b > 12 && a <= 12) {
      month = a;
      day = b;
    } else if (a === b && a >= 1 && a <= 12) {
      month = a;
      day = b;
    } else if (!options.allowAmbiguous) {
      return { ok: false, reason: 'ambiguous_date' };
    } else {
      month = a;
      day = b;
      confidence = 'heuristic';
    }
    if (!isValidCalendarDate(year, month, day)) {
      return { ok: false, reason: 'invalid_calendar_date' };
    }
    const utcMs =
      role === 'end'
        ? toUtcMs(year, month, day, 23, 59, 59, 999)
        : toUtcMs(year, month, day, 0, 0, 0, 0);
    return { ok: true, utcMs, iso: formatUtcIso(utcMs), confidence };
  }

  return { ok: false, reason: 'unrecognized_date_format' };
}

export type EpochUnit = 'seconds' | 'milliseconds' | 'microseconds';

export function parseEpochTimestamp(
  value: number,
):
  | { ok: true; utcMs: number; iso: string; unit: EpochUnit; confidence: 'heuristic' }
  | { ok: false; reason: string } {
  if (!Number.isFinite(value)) {
    return { ok: false, reason: 'non_finite_epoch' };
  }
  const abs = Math.abs(value);
  let unit: EpochUnit;
  let utcMs: number;
  if (abs < 1e11) {
    unit = 'seconds';
    utcMs = Math.trunc(value * 1000);
  } else if (abs < 1e14) {
    unit = 'milliseconds';
    utcMs = Math.trunc(value);
  } else {
    unit = 'microseconds';
    utcMs = Math.trunc(value / 1000);
  }

  // Max JS Date range: +-8.64e15 ms
  if (Math.abs(utcMs) > 8_640_000_000_000_000) {
    return { ok: false, reason: 'epoch_out_of_range' };
  }
  return {
    ok: true,
    utcMs,
    iso: formatUtcIso(utcMs),
    unit,
    confidence: 'heuristic',
  };
}

/**
 * Parses CLI `--horizon <duration>` (e.g. `730d`, `48h`, `2y`, `365`).
 * Returns integer days >= 0.
 */
export function parseHorizonDuration(raw: string): number {
  const trimmed = raw.trim().toLowerCase();
  const match = trimmed.match(/^(\d+)(d|h|y)?$/);
  if (!match) {
    throw new Error(
      `Invalid --horizon duration "${raw}". Expected e.g. 730d, 48h, 2y, or days integer.`,
    );
  }
  const value = Number(match[1]);
  const unit = match[2] ?? 'd';
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Invalid negative or overflowing --horizon duration: "${raw}"`);
  }
  if (unit === 'h') return Math.floor(value / 24);
  if (unit === 'y') return value * 365;
  return value;
}

export interface DstTransitionInfo {
  zone: string;
  kind: 'spring-forward' | 'fall-back';
  utcMs: number;
  utcIso: string;
  gapLocalHours?: [number, number];
}

export const VENDORED_DST_ZONES = [
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Australia/Sydney',
  'UTC',
  'Etc/UTC',
] as const;

function nthSundayOfMonth(year: number, month: number, nth: number): number {
  const firstDow = new Date(toUtcMs(year, month, 1)).getUTCDay(); // 0=Sun
  const offset = (7 - firstDow) % 7;
  return 1 + offset + (nth - 1) * 7;
}

function lastSundayOfMonth(year: number, month: number): number {
  const lastDay = daysInMonth(year, month);
  const lastDow = new Date(toUtcMs(year, month, lastDay)).getUTCDay();
  return lastDay - lastDow;
}

function getZoneYearTransitions(zone: string, year: number): DstTransitionInfo[] {
  if (zone === 'America/New_York') {
    const springDay = nthSundayOfMonth(year, 3, 2);
    const fallDay = nthSundayOfMonth(year, 11, 1);
    const springMs = toUtcMs(year, 3, springDay, 7, 0, 0, 0); // 02:00 EST -> 03:00 EDT
    const fallMs = toUtcMs(year, 11, fallDay, 6, 0, 0, 0); // 02:00 EDT -> 01:00 EST
    return [
      {
        zone,
        kind: 'spring-forward',
        utcMs: springMs,
        utcIso: formatUtcIso(springMs),
        gapLocalHours: [2, 3],
      },
      {
        zone,
        kind: 'fall-back',
        utcMs: fallMs,
        utcIso: formatUtcIso(fallMs),
        gapLocalHours: [1, 2],
      },
    ];
  }
  if (zone === 'America/Los_Angeles') {
    const springDay = nthSundayOfMonth(year, 3, 2);
    const fallDay = nthSundayOfMonth(year, 11, 1);
    const springMs = toUtcMs(year, 3, springDay, 10, 0, 0, 0);
    const fallMs = toUtcMs(year, 11, fallDay, 9, 0, 0, 0);
    return [
      {
        zone,
        kind: 'spring-forward',
        utcMs: springMs,
        utcIso: formatUtcIso(springMs),
        gapLocalHours: [2, 3],
      },
      {
        zone,
        kind: 'fall-back',
        utcMs: fallMs,
        utcIso: formatUtcIso(fallMs),
        gapLocalHours: [1, 2],
      },
    ];
  }
  if (zone === 'Europe/London' || zone === 'Europe/Berlin') {
    const springDay = lastSundayOfMonth(year, 3);
    const fallDay = lastSundayOfMonth(year, 10);
    const springMs = toUtcMs(year, 3, springDay, 1, 0, 0, 0);
    const fallMs = toUtcMs(year, 10, fallDay, 1, 0, 0, 0);
    const springStart = zone === 'Europe/London' ? 1 : 2;
    const fallStart = zone === 'Europe/London' ? 1 : 2;
    return [
      {
        zone,
        kind: 'spring-forward',
        utcMs: springMs,
        utcIso: formatUtcIso(springMs),
        gapLocalHours: [springStart, springStart + 1],
      },
      {
        zone,
        kind: 'fall-back',
        utcMs: fallMs,
        utcIso: formatUtcIso(fallMs),
        gapLocalHours: [fallStart, fallStart + 1],
      },
    ];
  }
  if (zone === 'Australia/Sydney') {
    const fallDay = nthSundayOfMonth(year, 4, 1);
    const springDay = nthSundayOfMonth(year, 10, 1);
    const fallMs = toUtcMs(year, 4, fallDay - 1, 16, 0, 0, 0);
    const springMs = toUtcMs(year, 10, springDay - 1, 16, 0, 0, 0);
    return [
      {
        zone,
        kind: 'fall-back',
        utcMs: fallMs,
        utcIso: formatUtcIso(fallMs),
        gapLocalHours: [2, 3],
      },
      {
        zone,
        kind: 'spring-forward',
        utcMs: springMs,
        utcIso: formatUtcIso(springMs),
        gapLocalHours: [2, 3],
      },
    ];
  }
  return [];
}

/**
 * Resolves the next DST transition purely from the vendored static ruleset (ADR 006: zero Intl).
 */
export function findNextDstTransition(zone: string, afterUtcMs: number): DstTransitionInfo | null {
  if (
    !(VENDORED_DST_ZONES as readonly string[]).includes(zone) ||
    zone === 'UTC' ||
    zone === 'Etc/UTC'
  ) {
    return null;
  }
  const baseYear = new Date(afterUtcMs).getUTCFullYear();
  const candidates = [
    ...getZoneYearTransitions(zone, baseYear),
    ...getZoneYearTransitions(zone, baseYear + 1),
  ].filter((t) => t.utcMs >= afterUtcMs);
  candidates.sort((a, b) => a.utcMs - b.utcMs);
  return candidates[0] ?? null;
}

/**
 * Checks whether a local wall-clock hour falls inside a vendored zone's DST gap/overlap window.
 */
export function isLocalTimeAffectedByDst(zone: string, hour: number): 'gap' | 'overlap' | null {
  if (
    zone === 'America/New_York' ||
    zone === 'America/Los_Angeles' ||
    zone === 'Australia/Sydney'
  ) {
    if (hour === 2) return 'gap';
    if (hour === 1) return 'overlap';
  }
  if (zone === 'Europe/London') {
    if (hour === 1) return 'gap';
  }
  if (zone === 'Europe/Berlin') {
    if (hour === 2) return 'gap';
  }
  return null;
}
