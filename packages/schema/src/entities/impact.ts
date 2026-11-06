import { z } from 'zod';
import { EdgeEvidenceSchema, EdgeEvidence, EDGE_KINDS, EdgeKind } from './edge.js';

export interface ImpactPathEdge {
  from: string;
  to: string;
  kind: EdgeKind;
  evidence: EdgeEvidence;
}

export const ImpactPathEdgeSchema: z.ZodType<ImpactPathEdge> = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  kind: z.enum(EDGE_KINDS),
  evidence: EdgeEvidenceSchema,
});

export interface ImpactPath {
  nodes: string[];
  edges: ImpactPathEdge[];
}

export const ImpactPathSchema: z.ZodType<ImpactPath> = z.object({
  nodes: z.array(z.string().min(1)).min(1),
  edges: z.array(ImpactPathEdgeSchema),
});

export interface Impact {
  findingId?: string;
  nodeId?: string;
  hardReach: number;
  degradedReach: number;
  entryPoints: string[];
  paths: ImpactPath[];
  lowerBound: true;
}

export const ImpactSchema: z.ZodType<Impact> = z
  .object({
    findingId: z.string().min(1).optional(),
    nodeId: z.string().min(1).optional(),
    hardReach: z.number().int().nonnegative('hardReach must be non-negative'),
    degradedReach: z.number().int().nonnegative('degradedReach must be non-negative'),
    entryPoints: z.array(z.string().min(1)),
    paths: z.array(ImpactPathSchema),
    lowerBound: z.literal(true, {
      errorMap: () => ({ message: 'Impact reach must be reported with lowerBound: true' }),
    }),
  })
  .refine((data) => Boolean(data.findingId || data.nodeId), {
    message: 'Impact must specify at least one of findingId or nodeId',
    path: ['findingId'],
  });
