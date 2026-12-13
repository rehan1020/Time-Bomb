import fs from 'node:fs';
import {
  Finding,
  computeDaysRemaining,
  createFindingId,
  createModuleNodeId,
  compareCodepoints,
} from '@rehan-shashi/timebomb-schema';
import { ParsedFile, splitLines } from '@rehan-shashi/timebomb-parsers';
import {
  ConfigValidationError,
  TimebombClock,
  TimebombConfig,
  parseCalendarDate,
  toUtcMs,
} from '@rehan-shashi/timebomb-core';
import { GraphStore } from '@rehan-shashi/timebomb-graph';

export interface InlineWaiver {
  detectorId: string;
  file: string;
  line: number;
  reason: string;
  owner: string;
  until: string;
  fingerprint?: string;
}

const ALLOWED_INLINE_KEYS = new Set(['reason', 'until', 'owner', 'fingerprint']);

function parseInlineKeyValues(rawArgs: string, file: string, line: number): Record<string, string> {
  const result: Record<string, string> = {};
  let i = 0;
  const len = rawArgs.length;

  while (i < len) {
    while (i < len && (rawArgs[i] === ' ' || rawArgs[i] === '\t')) i++;
    if (i >= len) break;

    const eqIdx = rawArgs.indexOf('=', i);
    if (eqIdx === -1) {
      throw new ConfigValidationError(
        'TBE-2005',
        `${file}:${line}: Malformed timebomb-ignore attribute near "${rawArgs.slice(i, i + 24)}"`,
      );
    }

    const key = rawArgs.slice(i, eqIdx).trim();
    if (!ALLOWED_INLINE_KEYS.has(key)) {
      throw new ConfigValidationError(
        'TBE-2005',
        `${file}:${line}: Unknown timebomb-ignore attribute '${key}' (allowed: reason, until, owner, fingerprint)`,
      );
    }

    i = eqIdx + 1;
    let val = '';
    if (i < len && (rawArgs[i] === '"' || rawArgs[i] === "'")) {
      const quote = rawArgs[i]!;
      i++;
      const closeIdx = rawArgs.indexOf(quote, i);
      if (closeIdx === -1) {
        throw new ConfigValidationError(
          'TBE-2005',
          `${file}:${line}: Unterminated string literal for '${key}' in timebomb-ignore comment`,
        );
      }
      val = rawArgs.slice(i, closeIdx);
      i = closeIdx + 1;
    } else {
      let end = i;
      while (end < len && rawArgs[end] !== ' ' && rawArgs[end] !== '\t') end++;
      val = rawArgs.slice(i, end);
      i = end;
    }
    result[key] = val;
  }

  return result;
}

export function parseInlineWaivers(parsedFiles: ParsedFile[]): InlineWaiver[] {
  const waivers: InlineWaiver[] = [];

  for (const file of parsedFiles) {
    if (!file.content.includes('timebomb-ignore:')) continue;
    const rel = file.relativePath ?? file.path;
    const { lines } = splitLines(file.content);

    for (let idx = 0; idx < lines.length; idx++) {
      const lineText = lines[idx] ?? '';
      if (lineText.length > 20000) continue;
      const markerIdx = lineText.indexOf('timebomb-ignore:');
      if (markerIdx === -1) continue;
      // Only parse actual comment directives (//, #, /*, <!--), never string literals or prose
      const beforeMarker = lineText.slice(0, markerIdx);
      if (!/(?:^|\s)(\/\/|#|\/\*|<!--)\s*$/.test(beforeMarker)) continue;

      const lineNum = idx + 1;
      const afterMarker = lineText.slice(markerIdx + 'timebomb-ignore:'.length).trim();
      const firstSpace = afterMarker.search(/\s/);
      const detectorId = (
        firstSpace === -1 ? afterMarker : afterMarker.slice(0, firstSpace)
      ).trim();
      const rest = firstSpace === -1 ? '' : afterMarker.slice(firstSpace + 1).trim();

      if (!/^TB-[A-Z0-9-]+$/.test(detectorId)) {
        throw new ConfigValidationError(
          'TBE-2005',
          `${rel}:${lineNum}: Invalid detector ID '${detectorId}' in timebomb-ignore comment`,
        );
      }

      const attrs = parseInlineKeyValues(rest, rel, lineNum);
      if (!attrs.reason || !attrs.reason.trim()) {
        throw new ConfigValidationError(
          'TBE-2005',
          `${rel}:${lineNum}: timebomb-ignore missing required 'reason' attribute`,
        );
      }
      if (!attrs.owner || !attrs.owner.trim()) {
        throw new ConfigValidationError(
          'TBE-2005',
          `${rel}:${lineNum}: timebomb-ignore missing required 'owner' attribute`,
        );
      }
      if (!attrs.until || !/^\d{4}-\d{2}-\d{2}$/.test(attrs.until)) {
        throw new ConfigValidationError(
          'TBE-2005',
          `${rel}:${lineNum}: timebomb-ignore 'until' must be YYYY-MM-DD`,
        );
      }
      const parsedUntil = parseCalendarDate(attrs.until);
      if (!parsedUntil.ok) {
        throw new ConfigValidationError(
          'TBE-2005',
          `${rel}:${lineNum}: Invalid calendar date '${attrs.until}' in timebomb-ignore`,
        );
      }

      waivers.push({
        detectorId,
        file: rel,
        line: lineNum,
        reason: attrs.reason.trim(),
        owner: attrs.owner.trim(),
        until: attrs.until,
        fingerprint: attrs.fingerprint?.trim(),
      });
    }
  }

  return waivers;
}

export function loadBaselineIds(baselinePath: string): Set<string> {
  if (!fs.existsSync(baselinePath)) {
    throw new ConfigValidationError('TBE-2001', `Baseline file not found: ${baselinePath}`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(baselinePath, 'utf-8'));
  } catch {
    throw new ConfigValidationError('TBE-2002', `Invalid JSON in baseline file`);
  }

  const ids = new Set<string>();
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') ids.add(item);
      else if (
        item &&
        typeof item === 'object' &&
        typeof (item as { id?: unknown }).id === 'string'
      ) {
        ids.add((item as { id: string }).id);
      }
    }
  } else if (raw && typeof raw === 'object') {
    const rec = raw as Record<string, unknown>;
    const list = Array.isArray(rec.findings) ? rec.findings : Array.isArray(rec.ids) ? rec.ids : [];
    for (const item of list) {
      if (typeof item === 'string') ids.add(item);
      else if (
        item &&
        typeof item === 'object' &&
        typeof (item as { id?: unknown }).id === 'string'
      ) {
        ids.add((item as { id: string }).id);
      }
    }
  } else {
    throw new ConfigValidationError(
      'TBE-2002',
      `Baseline file must be a JSON array or object with findings/ids array`,
    );
  }
  return ids;
}

function untilDeadlineUtcMs(untilYmd: string): number {
  const parts = untilYmd.split('-').map((p) => Number(p));
  return toUtcMs(parts[0]!, parts[1]!, parts[2]!, 23, 59, 59, 999);
}

function createExpiredWaiverFinding(params: {
  file: string;
  line: number;
  detectorId: string;
  until: string;
  owner: string;
  reason: string;
  clock: TimebombClock;
  graphStore: GraphStore;
}): Finding {
  const modNodeId = createModuleNodeId(params.file);
  const deadlineMs = untilDeadlineUtcMs(params.until);
  const daysRemaining = computeDaysRemaining(deadlineMs, params.clock.nowMs());
  const detonatesAt = `${params.until}T23:59:59.000Z`;
  return {
    id: createFindingId(
      'TB-WAIVER-EXPIRED',
      modNodeId,
      params.file,
      params.line,
      `${params.detectorId}:${params.until}`,
    ),
    detectorId: 'TB-WAIVER-EXPIRED',
    nodeId: params.graphStore.getNode(modNodeId) ? modNodeId : createModuleNodeId(params.file),
    detonatesAt,
    daysRemaining,
    severity: 'high',
    confidence: 'exact',
    status: 'expired',
    evidence: [
      {
        file: params.file,
        startLine: params.line,
        endLine: params.line,
        message: `Waiver for ${params.detectorId} expired on ${params.until} (owner: ${params.owner}, reason: ${params.reason})`,
      },
    ],
    remediation: {
      suggestion: `Fix the underlying ${params.detectorId} finding or renew waiver for ${params.owner} with a future until date.`,
    },
  };
}

export function applySuppressions(params: {
  findings: Finding[];
  parsedFiles: ParsedFile[];
  config: TimebombConfig;
  clock: TimebombClock;
  baselineIds?: Set<string>;
  graphStore: GraphStore;
}): {
  activeFindings: Finding[];
  suppressedFindings: Finding[];
} {
  const inlineWaivers = parseInlineWaivers(params.parsedFiles);
  const configWaivers = params.config.waivers ?? [];
  const nowMs = params.clock.nowMs();

  const activeFindings: Finding[] = [];
  const suppressedFindings: Finding[] = [];
  const expiredWaiverFindings = new Map<string, Finding>();

  for (const finding of params.findings) {
    const ev = finding.evidence[0];
    const fFile = ev?.file ?? '';
    const fLine = ev?.startLine ?? 1;

    let suppressed: Finding | undefined;

    // 1. Check fingerprint-bound inline comment waivers (adjacent line or inline line only)
    for (const iw of inlineWaivers) {
      if (iw.detectorId !== finding.detectorId || iw.file !== fFile) continue;
      if (iw.line !== fLine && iw.line !== fLine - 1) continue;
      if (iw.fingerprint && !finding.id.startsWith(iw.fingerprint)) continue;

      const untilMs = untilDeadlineUtcMs(iw.until);
      if (untilMs < nowMs) {
        const exp = createExpiredWaiverFinding({
          file: iw.file,
          line: iw.line,
          detectorId: iw.detectorId,
          until: iw.until,
          owner: iw.owner,
          reason: iw.reason,
          clock: params.clock,
          graphStore: params.graphStore,
        });
        expiredWaiverFindings.set(exp.id, exp);
      } else {
        suppressed = {
          ...finding,
          suppression: {
            kind: 'inline',
            reason: iw.reason,
            owner: iw.owner,
            until: iw.until,
            fingerprint: finding.id,
            sourceFile: iw.file,
            sourceLine: iw.line,
          },
        };
        break;
      }
    }

    // 2. Check config waivers (.timebomb.yml)
    if (!suppressed) {
      for (const cw of configWaivers) {
        if (cw.findingId && cw.findingId !== finding.id) continue;
        if (cw.detectorId && cw.detectorId !== finding.detectorId) continue;
        if (cw.path && cw.path !== fFile) continue;

        const untilMs = untilDeadlineUtcMs(cw.until);
        if (untilMs < nowMs) {
          const exp = createExpiredWaiverFinding({
            file: cw.file ?? '.timebomb.yml',
            line: cw.line ?? 1,
            detectorId: cw.detectorId ?? finding.detectorId,
            until: cw.until,
            owner: cw.owner,
            reason: cw.reason,
            clock: params.clock,
            graphStore: params.graphStore,
          });
          expiredWaiverFindings.set(exp.id, exp);
        } else {
          suppressed = {
            ...finding,
            suppression: {
              kind: 'config',
              reason: cw.reason,
              owner: cw.owner,
              until: cw.until,
              fingerprint: finding.id,
              sourceFile: cw.file ?? '.timebomb.yml',
              sourceLine: cw.line ?? 1,
            },
          };
          break;
        }
      }
    }

    // 3. Check baseline accepted finding IDs
    if (!suppressed && params.baselineIds?.has(finding.id)) {
      suppressed = {
        ...finding,
        suppression: {
          kind: 'baseline',
          reason: 'Accepted in baseline',
          fingerprint: finding.id,
        },
      };
    }

    if (suppressed) {
      suppressedFindings.push(suppressed);
    } else {
      activeFindings.push(finding);
    }
  }

  for (const exp of expiredWaiverFindings.values()) {
    activeFindings.push(exp);
  }

  suppressedFindings.sort((a, b) => compareCodepoints(a.id, b.id));
  return { activeFindings, suppressedFindings };
}
