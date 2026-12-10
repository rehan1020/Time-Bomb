import { z } from 'zod';

export const NODE_TYPES = [
  'cert',
  'key',
  'dependency',
  'image',
  'module',
  'function',
  'env',
  'flag',
  'cron',
  'workflow',
  'job',
  'service',
  'endpoint',
  'external',
] as const;
export type NodeType = (typeof NODE_TYPES)[number];

export const ENVIRONMENTS = [
  'prod',
  'test',
  'dev',
  'docs',
  'examples',
  'vendor',
  'generated',
  'unknown',
] as const;
export type Environment = (typeof ENVIRONMENTS)[number];

export interface Location {
  file: string;
  startLine: number;
  endLine: number;
  startColumn?: number;
  endColumn?: number;
}

export const LocationSchema: z.ZodType<Location> = z.object({
  file: z.string().min(1, 'File path cannot be empty'),
  startLine: z.number().int().positive('startLine must be positive'),
  endLine: z.number().int().positive('endLine must be positive'),
  startColumn: z.number().int().positive().optional(),
  endColumn: z.number().int().positive().optional(),
});

export interface Node {
  id: string;
  type: NodeType;
  label: string;
  location: Location;
  env: Environment;
  meta?: Record<string, unknown>;
}

export const NodeSchema: z.ZodType<Node> = z.object({
  id: z.string().min(1, 'Node ID cannot be empty'),
  type: z.enum(NODE_TYPES, {
    errorMap: () => ({ message: `Invalid node type. Must be one of: ${NODE_TYPES.join(', ')}` }),
  }),
  label: z.string().min(1, 'Label cannot be empty'),
  location: LocationSchema,
  env: z.enum(ENVIRONMENTS, {
    errorMap: () => ({
      message: `Invalid environment. Must be one of: ${ENVIRONMENTS.join(', ')}`,
    }),
  }),
  meta: z.record(z.unknown()).optional(),
});
