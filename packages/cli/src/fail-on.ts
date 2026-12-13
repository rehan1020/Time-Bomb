import { Finding, FindingSeverity, FINDING_SEVERITIES } from '@rehan-shashi/timebomb-schema';
import { ConfigValidationError } from '@rehan-shashi/timebomb-core';

const SEVERITY_LEVELS: Record<FindingSeverity, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
  info: 0,
};

export interface FailOnClause {
  minSeverity?: FindingSeverity;
  minConfidence?: 'exact' | 'heuristic';
  maxDaysRemaining?: number;
  statuses?: Set<string>;
  detectorId?: string;
}

export function parseFailOnExpression(expr: string): FailOnClause | 'none' {
  const trimmed = expr.trim();
  if (!trimmed || trimmed.toLowerCase() === 'none') {
    return 'none';
  }

  const clause: FailOnClause = {};
  const parts = trimmed
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  for (const part of parts) {
    const lower = part.toLowerCase();
    if ((FINDING_SEVERITIES as readonly string[]).includes(lower)) {
      clause.minSeverity = lower as FindingSeverity;
      continue;
    }

    if (/^(TB-[A-Z0-9-]+):([a-z]+)$/i.test(part)) {
      const m = /^(TB-[A-Z0-9-]+):([a-z]+)$/i.exec(part)!;
      const sev = m[2]!.toLowerCase();
      if (!(FINDING_SEVERITIES as readonly string[]).includes(sev)) {
        throw new ConfigValidationError(
          'TBE-2007',
          `Invalid severity '${sev}' in --fail-on detector override '${part}'`,
        );
      }
      clause.detectorId = m[1]!.toUpperCase();
      clause.minSeverity = sev as FindingSeverity;
      continue;
    }

    if (lower.startsWith('confidence>=') || lower.startsWith('confidence=')) {
      const val = lower.split('=').pop()!;
      if (val !== 'exact' && val !== 'heuristic') {
        throw new ConfigValidationError(
          'TBE-2007',
          `Invalid confidence value '${val}' in --fail-on expression`,
        );
      }
      clause.minConfidence = val;
      continue;
    }

    if (/^(?:days|daysremaining)<=\s*(-?\d+)$/.test(lower)) {
      const m = /^(?:days|daysremaining)<=\s*(-?\d+)$/.exec(lower)!;
      clause.maxDaysRemaining = Number(m[1]);
      continue;
    }

    if (lower.startsWith('status=')) {
      const val = lower.slice('status='.length);
      const list = val
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean);
      if (list.length === 0) {
        throw new ConfigValidationError('TBE-2007', `Empty status list in --fail-on '${part}'`);
      }
      clause.statuses = new Set(list);
      continue;
    }

    if (lower.startsWith('detector=')) {
      clause.detectorId = part.slice('detector='.length).trim().toUpperCase();
      continue;
    }

    throw new ConfigValidationError('TBE-2007', `Unrecognized --fail-on predicate '${part}'`);
  }

  return clause;
}

/**
 * Evaluates parsed `--fail-on` predicate strictly against unsuppressed active findings.
 */
export function evaluateFailOn(
  expr: string,
  activeFindings: Finding[],
  detectorOverrides?: Record<string, string>,
): boolean {
  const parsed = parseFailOnExpression(expr);
  if (parsed === 'none') return false;

  for (const finding of activeFindings) {
    if (parsed.detectorId && finding.detectorId !== parsed.detectorId) continue;

    // Optional per-detector severity override from config
    const overrideSev = detectorOverrides?.[finding.detectorId] as FindingSeverity | undefined;
    const minSev = overrideSev ?? parsed.minSeverity;

    if (minSev && SEVERITY_LEVELS[finding.severity] < SEVERITY_LEVELS[minSev]) {
      continue;
    }
    if (parsed.minConfidence === 'exact' && finding.confidence !== 'exact') {
      continue;
    }
    if (parsed.maxDaysRemaining !== undefined) {
      if (finding.daysRemaining === null || finding.daysRemaining > parsed.maxDaysRemaining) {
        continue;
      }
    }
    if (parsed.statuses) {
      const effectiveStatus =
        finding.status ??
        (finding.daysRemaining !== null && finding.daysRemaining <= 0 ? 'expired' : 'upcoming');
      if (!parsed.statuses.has(effectiveStatus)) {
        continue;
      }
    }

    return true;
  }

  return false;
}
