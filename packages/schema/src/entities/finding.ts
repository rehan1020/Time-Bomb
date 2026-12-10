import { z } from 'zod';
import { ENVIRONMENTS, type Environment } from './node.js';

export const FINDING_SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const;
export type FindingSeverity = (typeof FINDING_SEVERITIES)[number];

export const FINDING_CONFIDENCES = ['exact', 'heuristic'] as const;
export type FindingConfidence = (typeof FINDING_CONFIDENCES)[number];

export const FINDING_STATUSES = [
  'expired',
  'upcoming',
  'unknown',
  'not-yet-valid',
  'already-triggered-cutoff',
] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];

export const MS_PER_DAY = 86_400_000;

/**
 * Deterministic signed integer day-difference calculation using floor toward negative infinity.
 * Returns floor((deadlineMs - nowMs) / 86_400_000).
 */
export function computeDaysRemaining(deadlineMs: number, nowMs: number): number {
  return Math.floor((deadlineMs - nowMs) / MS_PER_DAY);
}

/**
 * Canonical shared formatter for daysRemaining & status across all Timebomb outputs.
 */
export function formatDaysRemaining(daysRemaining: number | null, status?: FindingStatus): string {
  if (status === 'not-yet-valid') {
    return daysRemaining !== null && daysRemaining > 0
      ? `NOT YET VALID (${daysRemaining}d)`
      : 'NOT YET VALID';
  }
  if (status === 'already-triggered-cutoff') {
    return daysRemaining !== null ? `TRIGGERED (${daysRemaining}d)` : 'TRIGGERED';
  }
  if (status === 'unknown' || daysRemaining === null) {
    return 'Indefinite';
  }
  if (status === 'expired' || daysRemaining < 0 || (status !== 'upcoming' && daysRemaining <= 0)) {
    return `EXPIRED (${daysRemaining}d)`;
  }
  return `${daysRemaining}d`;
}

export interface FindingEvidence {
  file: string;
  startLine: number;
  endLine: number;
  snippet?: string;
  message?: string;
}

export const FindingEvidenceSchema: z.ZodType<FindingEvidence> = z.object({
  file: z.string().min(1, 'Evidence file path cannot be empty'),
  startLine: z.number().int().positive('startLine must be positive'),
  endLine: z.number().int().positive('endLine must be positive'),
  snippet: z.string().optional(),
  message: z.string().optional(),
});

export interface FindingRemediation {
  suggestion: string;
  diffSnippet?: string;
  docsUrl?: string;
}

export const FindingRemediationSchema: z.ZodType<FindingRemediation> = z.object({
  suggestion: z.string().min(1, 'Remediation suggestion cannot be empty'),
  diffSnippet: z.string().optional(),
  docsUrl: z.string().url().optional(),
});

export interface FindingSuppression {
  kind: 'inline' | 'config' | 'baseline';
  reason: string;
  owner?: string;
  until?: string;
  fingerprint?: string;
  sourceFile?: string;
  sourceLine?: number;
}

export const FindingSuppressionSchema: z.ZodType<FindingSuppression> = z.object({
  kind: z.enum(['inline', 'config', 'baseline']),
  reason: z.string().min(1),
  owner: z.string().optional(),
  until: z.string().optional(),
  fingerprint: z.string().optional(),
  sourceFile: z.string().optional(),
  sourceLine: z.number().int().positive().optional(),
});

export interface Finding {
  id: string;
  detectorId: string;
  nodeId: string;
  detonatesAt: string | null;
  daysRemaining: number | null;
  severity: FindingSeverity;
  confidence: FindingConfidence;
  status?: FindingStatus;
  env?: Environment;
  suppression?: FindingSuppression;
  evidence: FindingEvidence[];
  remediation: FindingRemediation;
}

export const FindingSchema: z.ZodType<Finding> = z.object({
  id: z.string().min(1, 'Finding ID cannot be empty'),
  detectorId: z.string().min(1, 'Detector ID cannot be empty'),
  nodeId: z.string().min(1, 'Node ID cannot be empty'),
  detonatesAt: z.string().datetime().nullable(),
  daysRemaining: z.number().int().nullable(),
  severity: z.enum(FINDING_SEVERITIES, {
    errorMap: () => ({
      message: `Invalid finding severity. Must be one of: ${FINDING_SEVERITIES.join(', ')}`,
    }),
  }),
  confidence: z.enum(FINDING_CONFIDENCES, {
    errorMap: () => ({
      message: `Invalid finding confidence. Must be one of: ${FINDING_CONFIDENCES.join(', ')}`,
    }),
  }),
  status: z.enum(FINDING_STATUSES).optional(),
  env: z.enum(ENVIRONMENTS).optional(),
  suppression: FindingSuppressionSchema.optional(),
  evidence: z.array(FindingEvidenceSchema).min(1, 'Finding must carry at least one evidence item'),
  remediation: FindingRemediationSchema,
});
