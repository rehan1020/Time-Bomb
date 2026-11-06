import { describe, it, expect } from 'vitest';
import { NodeSchema, createNodeId, NODE_TYPES, ENVIRONMENTS } from '../src/index.js';

describe('Node Entity & Schema', () => {
  it('creates deterministic stable content hash IDs', () => {
    const id1 = createNodeId('cert', 'certs/server.crt', 1, 'server.crt');
    const id2 = createNodeId('cert', 'certs/server.crt', 1, 'server.crt');
    const id3 = createNodeId('cert', 'certs/client.crt', 1, 'client.crt');

    expect(id1).toBe(id2);
    expect(id1.startsWith('node_')).toBe(true);
    expect(id1).not.toBe(id3);
  });

  it('validates a valid node', () => {
    const validNode = {
      id: createNodeId('service', 'deploy.yaml', 10),
      type: 'service',
      label: 'api-service',
      location: {
        file: 'deploy.yaml',
        startLine: 10,
        endLine: 25,
      },
      env: 'prod',
      meta: { replicas: 2 },
    };

    const result = NodeSchema.safeParse(validNode);
    expect(result.success).toBe(true);
  });

  it('rejects an unsupported node type', () => {
    const invalidNode = {
      id: 'node_test',
      type: 'relational_db',
      label: 'db',
      location: { file: 'db.sql', startLine: 1, endLine: 5 },
      env: 'prod',
    };

    const result = NodeSchema.safeParse(invalidNode);
    expect(result.success).toBe(false);
  });

  it('rejects missing location line numbers', () => {
    const invalidNode = {
      id: 'node_test',
      type: 'module',
      label: 'auth',
      location: { file: 'auth.ts' },
      env: 'prod',
    };

    const result = NodeSchema.safeParse(invalidNode);
    expect(result.success).toBe(false);
  });
});
