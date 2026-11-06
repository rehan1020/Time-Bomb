import { describe, it, expect } from 'vitest';
import { ReportSchema, CURRENT_SCHEMA_VERSION } from '../src/index.js';

describe('Report Entity & Schema', () => {
  it('validates a complete scan report', () => {
    const validReport = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      repoRef: 'repo/app',
      scannedAt: '2026-11-06T12:00:00.000Z',
      clock: {
        now: '2026-11-06T12:00:00.000Z',
        isSimulated: true,
      },
      findings: [],
      graphStats: {
        nodeCount: 10,
        edgeCount: 15,
        density: 0.15,
        isolatedNodes: 1,
      },
      chokepoints: [
        {
          nodeId: 'node_shared_db',
          reach: 8,
          label: 'db',
          score: 8.8,
        },
      ],
      impacts: [],
    };

    const result = ReportSchema.safeParse(validReport);
    expect(result.success).toBe(true);
  });

  it('rejects an unsupported schema version', () => {
    const oldReport = {
      schemaVersion: '0.0.1',
      repoRef: 'repo/app',
      scannedAt: '2026-11-06T12:00:00.000Z',
      clock: { now: '2026-11-06T12:00:00.000Z', isSimulated: false },
      findings: [],
      graphStats: { nodeCount: 0, edgeCount: 0 },
      chokepoints: [],
    };

    const result = ReportSchema.safeParse(oldReport);
    expect(result.success).toBe(false);
  });
});
