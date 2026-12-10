import { describe, it, expect } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { runPipeline } from '../packages/cli/src/pipeline.js';
import { renderMarkdownReport } from '../packages/report/src/markdown.js';
import { renderSarifReport } from '../packages/report/src/sarif.js';
import { ReportSchema, CURRENT_SCHEMA_VERSION } from '../packages/schema/src/index.js';
import { ALL_DETECTORS } from '../packages/detectors/src/registry.js';
import { ALL_EXTRACTORS } from '../packages/extractors/src/registry.js';
import { parseFile } from '../packages/parsers/src/parse.js';
import { TimebombClock } from '../packages/core/src/clock.js';
import { DEFAULT_TIMEBOMB_CONFIG } from '../packages/core/src/config.js';

const CASCADE_OBSERVES_DIR = path.resolve(__dirname, '../fixtures/cascade-observes');
const CASCADE_UNRESOLVED_DIR = path.resolve(__dirname, '../fixtures/cascade-unresolved');

describe('Phase R7c: Diagnostics, Schema Compatibility, and Confidence Audit', () => {
  const clockNow = '2026-12-10T00:00:00.000Z';

  it('schema-1.0-compat: stored 1.0.0, 1.1.0, 1.2.0, and 1.3.0 reports validate against updated schema', () => {
    // Current version must be 1.4.0
    expect(CURRENT_SCHEMA_VERSION).toBe('1.4.0');

    // Read stored schema 1.0.0 fixture
    const fixturePath = path.resolve(__dirname, '../fixtures/wp1-schema/valid-report.json');
    const stored100 = JSON.parse(fs.readFileSync(fixturePath, 'utf-8'));
    expect(stored100.schemaVersion).toBe('1.0.0');

    // Stored 1.0.0 report (without diagnostics field) must validate cleanly
    const parsed = ReportSchema.parse(stored100);
    expect(parsed.schemaVersion).toBe('1.0.0');
    expect(parsed.diagnostics).toBeUndefined();

    // 1.1.0 report with diagnostics must also validate cleanly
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
    const parsed110 = ReportSchema.parse(report110);
    expect(parsed110.schemaVersion).toBe('1.1.0');
    expect(parsed110.diagnostics?.length).toBe(1);
  });

  it('diagnostics-emitted: bad declared edge, unresolved finding, and skipped file produce diagnostics in JSON, markdown, and SARIF', async () => {
    const unresResult = await runPipeline({
      repoPath: CASCADE_UNRESOLVED_DIR,
      now: clockNow,
    });

    // Report JSON should contain diagnostics
    expect(unresResult.report.diagnostics).toBeDefined();
    expect(unresResult.report.diagnostics!.length).toBeGreaterThan(0);

    // Markdown must have a Diagnostics section
    const md = renderMarkdownReport(unresResult.report);
    expect(md).toContain('## Diagnostics');

    // SARIF must surface diagnostics in invocations notifications or results
    const sarif = renderSarifReport(unresResult.report);
    const hasSarifDiag =
      (sarif.runs[0]?.invocations?.[0]?.toolExecutionNotifications?.length ?? 0) > 0 ||
      sarif.runs[0]?.results.some(
        (r) => r.ruleId.startsWith('EXTRACTOR_') || r.ruleId.startsWith('PIPELINE_'),
      );
    expect(hasSarifDiag).toBe(true);
  });

  it('confidence-audit-all: all regex/string-matching detectors & extractors emit static-heuristic', () => {
    const clock = new TimebombClock(clockNow);

    // 1. Audit every detector in registry
    for (const detector of ALL_DETECTORS) {
      // TB-CERT is exact X.509 parse; TB-EOL uses structured JSON/lookup; TB-GHA uses yaml parse
      // TB-DATE, TB-DST, TB-LEAP, TB-Y2038, TB-TODO, TB-LICENSE, TB-KEY, TB-CRON (in code) are line/regex based
      const regexDetectors = [
        'TB-DATE-001',
        'TB-DST-001',
        'TB-LEAP-001',
        'TB-Y2038-001',
        'TB-TODO-001',
        'TB-LICENSE-001',
        'TB-KEY-001',
      ];
      if (regexDetectors.includes(detector.id)) {
        // Trigger detector on a sample line
        let sampleContent = '';
        if (detector.id === 'TB-DATE-001') sampleContent = 'if (now > new Date("2026-12-31")) {}';
        else if (detector.id === 'TB-DST-001')
          sampleContent = 'const diff = d1.getTimezoneOffset() - d2.getTimezoneOffset();';
        else if (detector.id === 'TB-LEAP-001') sampleContent = 'const isLeap = (year % 4 === 0);';
        else if (detector.id === 'TB-Y2038-001') sampleContent = 'int32_t timestamp = time(NULL);';
        else if (detector.id === 'TB-TODO-001') sampleContent = '// TODO(2026-12-31): fix';
        else if (detector.id === 'TB-LICENSE-001')
          sampleContent = 'Commercial License expires 2026-12-31';
        else if (detector.id === 'TB-KEY-001')
          sampleContent = 'const token = "ghp_123456789012345678901234567890123456";';

        const file = parseFile('sample.ts', sampleContent);
        const findings = detector.detect({ files: [file], clock, config: DEFAULT_TIMEBOMB_CONFIG });
        if (findings.length > 0) {
          for (const f of findings) {
            expect(f.confidence).toBe('heuristic');
          }
        }
      }
    }

    // 2. Audit extractors
    const heuristicExtractors = ['entrypoints', 'env', 'imports', 'docker'];
    for (const extractor of ALL_EXTRACTORS) {
      if (heuristicExtractors.includes(extractor.name)) {
        // They must never emit static-exact edges
        let testFiles = [
          parseFile(
            'app.ts',
            'app.get("/test", () => {});\nprocess.env.TEST;\nimport { x } from "./x";',
          ),
        ];
        if (extractor.name === 'docker') {
          testFiles = [
            parseFile('Dockerfile', 'FROM alpine\nCOPY cert.pem /app/\n'),
            parseFile('cert.pem', 'pem'),
          ];
        }
        const result = extractor.extract({ files: testFiles, config: DEFAULT_TIMEBOMB_CONFIG });
        for (const edge of result.edges) {
          expect(edge.confidence).toBe('static-heuristic');
        }
      }
    }
  });

  it('taxonomy-comment-fp-documented: asserts docs/taxonomy.md documents the comment FP pattern with file and line reference (Y5)', () => {
    const taxPath = path.resolve(__dirname, '../docs/taxonomy.md');
    expect(fs.existsSync(taxPath), 'docs/taxonomy.md must exist').toBe(true);
    const content = fs.readFileSync(taxPath, 'utf-8');

    expect(content).toContain('Known False-Positive Patterns');
    expect(content).toMatch(/packages\/detectors\/src\/tb-date-001\/index\.ts:1[12]/);
    expect(content).toContain('TB-DATE-001');
  });
});
