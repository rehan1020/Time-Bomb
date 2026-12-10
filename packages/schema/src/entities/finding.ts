import { z } from 'zod';
import { ENVIRONMENTS, type Environment } from './node.js';

export const FINDING_SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const;
export type FindingSeverity = (typeof FINDING_SEVERITIES)[number];

export const FINDING_CONFIDENCES = ['exact', 'heuristic'] as const;
export type FindingConfidence = (typeof FINDING_CONFIDENCES)[number];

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

export interface Finding {
  id: string;
  detectorId: string;
  nodeId: string;
  detonatesAt: string | null;
  daysRemaining: number | null;
  severity: FindingSeverity;
  confidence: FindingConfidence;
  env?: Environment;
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
  env: z.enum(ENVIRONMENTS).optional(),
  evidence: z.array(FindingEvidenceSchema).min(1, 'Finding must carry at least one evidence item'),
  remediation: FindingRemediationSchema,
});
