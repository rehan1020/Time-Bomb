import { describe, it, expect } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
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

  it('schema-1.0-compat: stored schema 1.0.0 report validates under current validators and 1.1.0 validates with diagnostics', () => {
    const fixturePath = path.resolve(__dirname, '../../../fixtures/wp1-schema/valid-report.json');
    const stored100 = JSON.parse(fs.readFileSync(fixturePath, 'utf-8'));
    expect(stored100.schemaVersion).toBe('1.0.0');

    // 1. Stored 1.0.0 validates cleanly
    const parseResult100 = ReportSchema.safeParse(stored100);
    expect(parseResult100.success).toBe(true);
    if (parseResult100.success) {
      expect(parseResult100.data.schemaVersion).toBe('1.0.0');
      expect(parseResult100.data.diagnostics).toBeUndefined();
    }

    // 2. 1.1.0 with diagnostics validates cleanly
    const report110 = {
      ...stored100,
      schemaVersion: '1.1.0',
      diagnostics: [
        {
          code: 'UNRESOLVED_IMPORT',
          message: 'Could not resolve import ./utils.js',
          severity: 'warning',
          file: 'src/index.js',
          line: 1,
        },
      ],
    };
    const parseResult110 = ReportSchema.safeParse(report110);
    expect(parseResult110.success).toBe(true);
    if (parseResult110.success) {
      expect(parseResult110.data.schemaVersion).toBe('1.1.0');
      expect(parseResult110.data.diagnostics?.length).toBe(1);
    }

    // 3. 1.2.0 with expanded environments validates cleanly
    const report120 = {
      ...report110,
      schemaVersion: '1.2.0',
    };
    const parseResult120 = ReportSchema.safeParse(report120);
    expect(parseResult120.success).toBe(true);
    if (parseResult120.success) {
      expect(parseResult120.data.schemaVersion).toBe('1.2.0');
    }

    // 4. 1.3.0 with horizon separation & finding status validates cleanly
    const report130 = {
      ...report120,
      schemaVersion: '1.3.0',
      horizonDays: 730,
      beyondHorizonFindings: [],
    };
    const parseResult130 = ReportSchema.safeParse(report130);
    expect(parseResult130.success).toBe(true);
    if (parseResult130.success) {
      expect(parseResult130.data.schemaVersion).toBe('1.3.0');
    }

    // 5. 1.4.0 with eolSnapshot provenance validates cleanly
    const report140 = {
      ...report130,
      schemaVersion: '1.4.0',
      eolSnapshot: {
        id: 'endoflife-2026-11-01',
        fetchDate: '2026-11-01T00:00:00.000Z',
        checksum: 'sha256:0000',
        stale: false,
      },
    };
    const parseResult140 = ReportSchema.safeParse(report140);
    expect(parseResult140.success).toBe(true);
    if (parseResult140.success) {
      expect(parseResult140.data.schemaVersion).toBe('1.4.0');
    }

    // 6. 1.5.0 with technologyCoverage validates cleanly
    const report150 = {
      ...report140,
      schemaVersion: '1.5.0',
      technologyCoverage: { analyzed: ['docker'], detectedUnanalyzed: ['terraform'] },
    };
    const parseResult150 = ReportSchema.safeParse(report150);
    expect(parseResult150.success).toBe(true);
    if (parseResult150.success) {
      expect(parseResult150.data.schemaVersion).toBe('1.5.0');
    }
  });
});
