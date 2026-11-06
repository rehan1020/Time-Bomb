import { z } from 'zod';
import { SUPPORTED_SCHEMA_VERSIONS, SupportedSchemaVersion } from '../version.js';
import { NodeSchema, Node } from './node.js';
import { EdgeSchema, Edge } from './edge.js';

export interface TimebombGraph {
  schemaVersion: SupportedSchemaVersion;
  createdAt?: string;
  nodes: Node[];
  edges: Edge[];
  metadata?: Record<string, unknown>;
}

export const TimebombGraphSchema: z.ZodType<TimebombGraph> = z.object({
  schemaVersion: z.enum(SUPPORTED_SCHEMA_VERSIONS, {
    errorMap: () => ({
      message: `Unsupported schema version. Supported versions: ${SUPPORTED_SCHEMA_VERSIONS.join(', ')}`,
    }),
  }),
  createdAt: z.string().datetime().optional(),
  nodes: z.array(NodeSchema),
  edges: z.array(EdgeSchema),
  metadata: z.record(z.unknown()).optional(),
});
