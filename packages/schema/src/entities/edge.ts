import { z } from 'zod';

export const EDGE_KINDS = ['requires', 'optional', 'observes'] as const;
export type EdgeKind = (typeof EDGE_KINDS)[number];

export const EDGE_CONFIDENCES = ['static-exact', 'static-heuristic', 'declared'] as const;
export type EdgeConfidence = (typeof EDGE_CONFIDENCES)[number];

export const EDGE_FALLBACKS = [
  'none',
  'try-catch',
  'circuit-breaker',
  'flag-guard',
  'retry',
] as const;
export type EdgeFallback = (typeof EDGE_FALLBACKS)[number];

export interface EdgeEvidence {
  file: string;
  line: number;
  endLine?: number;
  snippetRef?: string;
  description?: string;
}

export const EdgeEvidenceSchema: z.ZodType<EdgeEvidence> = z.object({
  file: z.string().min(1, 'Evidence file path cannot be empty'),
  line: z.number().int().positive('Evidence line number must be positive'),
  endLine: z.number().int().positive().optional(),
  snippetRef: z.string().optional(),
  description: z.string().optional(),
});

export interface Edge {
  from: string;
  to: string;
  kind: EdgeKind;
  confidence: EdgeConfidence;
  evidence: EdgeEvidence;
  fallback: EdgeFallback;
}

export const EdgeSchema: z.ZodType<Edge> = z.object({
  from: z.string().min(1, 'Source node ID (from) cannot be empty'),
  to: z.string().min(1, 'Target node ID (to) cannot be empty'),
  kind: z.enum(EDGE_KINDS, {
    errorMap: () => ({ message: `Invalid edge kind. Must be one of: ${EDGE_KINDS.join(', ')}` }),
  }),
  confidence: z.enum(EDGE_CONFIDENCES, {
    errorMap: () => ({
      message: `Invalid edge confidence. Must be one of: ${EDGE_CONFIDENCES.join(', ')}`,
    }),
  }),
  evidence: EdgeEvidenceSchema,
  fallback: z.enum(EDGE_FALLBACKS, {
    errorMap: () => ({
      message: `Invalid edge fallback. Must be one of: ${EDGE_FALLBACKS.join(', ')}`,
    }),
  }),
});
