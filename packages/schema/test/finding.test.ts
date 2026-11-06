import { describe, it, expect } from 'vitest';
import { FindingSchema, createFindingId } from '../src/index.js';

describe('Finding Entity & Schema', () => {
  it('creates deterministic stable finding IDs', () => {
    const id1 = createFindingId(
      'TB-CERT-001',
      'node_cert',
      'server.crt',
      1,
      '2026-12-01T00:00:00Z',
    );
    const id2 = createFindingId(
      'TB-CERT-001',
      'node_cert',
      'server.crt',
      1,
      '2026-12-01T00:00:00Z',
    );
    const id3 = createFindingId(
      'TB-CERT-001',
      'node_cert',
      'server.crt',
      2,
      '2026-12-01T00:00:00Z',
    );

    expect(id1).toBe(id2);
    expect(id1.startsWith('find_')).toBe(true);
    expect(id1).not.toBe(id3);
  });

  it('validates a valid finding with evidence and remediation', () => {
    const validFinding = {
      id: createFindingId('TB-EOL-001', 'node_docker', 'Dockerfile', 1),
      detectorId: 'TB-EOL-001',
      nodeId: 'node_docker',
      detonatesAt: '2026-11-30T00:00:00.000Z',
      daysRemaining: 23,
      severity: 'high',
      confidence: 'exact',
      evidence: [
        {
          file: 'Dockerfile',
          startLine: 1,
          endLine: 1,
          snippet: 'FROM node:18-alpine',
          message: 'Node 18 reached EOL',
        },
      ],
      remediation: {
        suggestion: 'Upgrade base image to node:22-alpine',
      },
    };

    const result = FindingSchema.safeParse(validFinding);
    expect(result.success).toBe(true);
  });

  it('allows detonatesAt to be null for unbounded temporal risks', () => {
    const findingNullDate = {
      id: createFindingId('TB-TODO-001', 'node_code', 'app.ts', 10),
      detectorId: 'TB-TODO-001',
      nodeId: 'node_code',
      detonatesAt: null,
      daysRemaining: null,
      severity: 'low',
      confidence: 'heuristic',
      evidence: [
        {
          file: 'app.ts',
          startLine: 10,
          endLine: 10,
          snippet: '// TODO: replace temporary hack',
        },
      ],
      remediation: {
        suggestion: 'Remove temporary workaround',
      },
    };

    const result = FindingSchema.safeParse(findingNullDate);
    expect(result.success).toBe(true);
  });

  it('rejects finding with empty evidence array', () => {
    const invalidFinding = {
      id: 'find_x',
      detectorId: 'TB-CERT-001',
      nodeId: 'node_x',
      detonatesAt: '2026-12-01T00:00:00.000Z',
      daysRemaining: 5,
      severity: 'critical',
      confidence: 'exact',
      evidence: [],
      remediation: {
        suggestion: 'Renew cert',
      },
    };

    const result = FindingSchema.safeParse(invalidFinding);
    expect(result.success).toBe(false);
  });
});
