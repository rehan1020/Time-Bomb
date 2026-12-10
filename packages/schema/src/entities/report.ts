import { z } from 'zod';
import { SUPPORTED_SCHEMA_VERSIONS, SupportedSchemaVersion } from '../version.js';
import { FindingSchema, Finding } from './finding.js';
import { ImpactSchema, Impact } from './impact.js';
import { DiagnosticSchema, Diagnostic } from './diagnostic.js';

export interface ClockInfo {
  now: string;
  isSimulated: boolean;
}

export const ClockInfoSchema: z.ZodType<ClockInfo> = z.object({
  now: z.string().datetime(),
  isSimulated: z.boolean(),
});

export interface GraphStats {
  nodeCount: number;
  edgeCount: number;
  density?: number;
  isolatedNodes?: number;
}

export const GraphStatsSchema: z.ZodType<GraphStats> = z.object({
  nodeCount: z.number().int().nonnegative(),
  edgeCount: z.number().int().nonnegative(),
  density: z.number().min(0).max(1).optional(),
  isolatedNodes: z.number().int().nonnegative().optional(),
});

export interface Chokepoint {
  nodeId: string;
  reach: number;
  label: string;
  score: number;
}

export const ChokepointSchema: z.ZodType<Chokepoint> = z.object({
  nodeId: z.string().min(1),
  reach: z.number().int().nonnegative(),
  label: z.string().min(1),
  score: z.number().nonnegative(),
});

export interface EolSnapshotMetadata {
  id: string;
  fetchDate: string;
  checksum?: string;
  stale?: boolean;
}

export const EolSnapshotMetadataSchema: z.ZodType<EolSnapshotMetadata> = z.object({
  id: z.string().min(1),
  fetchDate: z.string().min(1),
  checksum: z.string().optional(),
  stale: z.boolean().optional(),
});

export interface Report {
  schemaVersion: SupportedSchemaVersion;
  repoRef: string;
  scannedAt: string;
  clock: ClockInfo;
  horizonDays?: number;
  eolSnapshot?: EolSnapshotMetadata;
  findings: Finding[];
  beyondHorizonFindings?: Finding[];
  graphStats: GraphStats;
  chokepoints: Chokepoint[];
  impacts?: Impact[];
  diagnostics?: Diagnostic[];
}

export const ReportSchema: z.ZodType<Report> = z.object({
  schemaVersion: z.enum(SUPPORTED_SCHEMA_VERSIONS, {
    errorMap: () => ({
      message: `Unsupported schema version. Supported versions: ${SUPPORTED_SCHEMA_VERSIONS.join(', ')}`,
    }),
  }),
  repoRef: z.string().min(1, 'repoRef cannot be empty'),
  scannedAt: z.string().datetime(),
  clock: ClockInfoSchema,
  horizonDays: z.number().int().nonnegative().optional(),
  eolSnapshot: EolSnapshotMetadataSchema.optional(),
  findings: z.array(FindingSchema),
  beyondHorizonFindings: z.array(FindingSchema).optional(),
  graphStats: GraphStatsSchema,
  chokepoints: z.array(ChokepointSchema),
  impacts: z.array(ImpactSchema).optional(),
  diagnostics: z.array(DiagnosticSchema).optional(),
});
