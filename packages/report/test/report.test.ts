import { describe, it, expect } from 'vitest';
import { Report } from '@rehan-shashi/timebomb-schema';
import {
  renderMarkdownReport,
  renderJsonReport,
  renderSarifReport,
  renderHtmlReport,
} from '../src/index.js';

describe('Report Emitters (Markdown, JSON, SARIF, HTML)', () => {
  const sampleReport: Report = {
    schemaVersion: '1.0.0',
    repoRef: 'example/repo',
    scannedAt: '2026-11-06T12:00:00.000Z',
    clock: { now: '2026-11-06T12:00:00.000Z', isSimulated: true },
    findings: [
      {
        id: 'find_1',
        detectorId: 'TB-CERT-001',
        nodeId: 'node_cert',
        detonatesAt: '2026-12-01T00:00:00.000Z',
        daysRemaining: 24,
        severity: 'critical',
        confidence: 'exact',
        evidence: [
          {
            file: 'server.crt',
            startLine: 1,
            endLine: 30,
            snippet: 'PEM CERTIFICATE',
            message: 'Cert expires in 24 days',
          },
        ],
        remediation: { suggestion: 'Rotate cert' },
      },
    ],
    graphStats: { nodeCount: 15, edgeCount: 20 },
    chokepoints: [{ nodeId: 'node_cert', reach: 8, label: 'server.crt', score: 8.0 }],
    impacts: [],
  };

  it('renderMarkdownReport: formats tables, evidence, and chokepoints', () => {
    const md = renderMarkdownReport(sampleReport);
    expect(md).toContain('# Timebomb Scan Report');
    expect(md).toContain('TB-CERT-001');
    expect(md).toContain('server.crt');
    expect(md).toContain('Total Nodes Analyzed | 15');
    expect(md).toContain('Single Points of Failure (Chokepoints)');
  });

  it('renderJsonReport: produces valid JSON matching input', () => {
    const jsonStr = renderJsonReport(sampleReport);
    const parsed = JSON.parse(jsonStr);
    expect(parsed.schemaVersion).toBe('1.0.0');
    expect(parsed.findings.length).toBe(1);
  });

  it('renderSarifReport: produces OASIS SARIF 2.1.0 log with mapped errors', () => {
    const sarif = renderSarifReport(sampleReport);
    expect(sarif.version).toBe('2.1.0');
    expect(sarif.runs[0]?.tool.driver.name).toBe('Timebomb');
    expect(sarif.runs[0]?.results.length).toBe(1);
    expect(sarif.runs[0]?.results[0]?.ruleId).toBe('TB-CERT-001');
    expect(sarif.runs[0]?.results[0]?.level).toBe('error'); // critical maps to error
  });

  it('renderHtmlReport: embeds json script tags for downstream viewer', () => {
    const html = renderHtmlReport(sampleReport);
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('id="timebomb-report-data"');
    expect(html).toContain('TB-CERT-001');
  });

  it('markdown-no-double-bold: never emits double bold **** in tables', () => {
    const expiredReport: Report = {
      ...sampleReport,
      findings: [
        {
          ...sampleReport.findings[0]!,
          daysRemaining: -10,
        },
      ],
    };
    const md = renderMarkdownReport(expiredReport);
    expect(md).not.toContain('****');
  });

  it('markdown-multiline-snippet-wellformed: all lines of multiline evidence snippets are indented by 4 spaces', () => {
    const multilineReport: Report = {
      ...sampleReport,
      findings: [
        {
          ...sampleReport.findings[0]!,
          evidence: [
            {
              file: 'server.crt',
              startLine: 1,
              endLine: 2,
              snippet: 'Subject: CN=test\nValid To: Dec 9 2026',
            },
          ],
        },
      ],
    };
    const md = renderMarkdownReport(multilineReport);
    const lines = md.split('\n');
    const fenceIndices: number[] = [];
    lines.forEach((l, idx) => {
      if (l.trim() === '```') fenceIndices.push(idx);
    });
    expect(fenceIndices.length).toBeGreaterThanOrEqual(2);
    for (let i = fenceIndices[0]! + 1; i < fenceIndices[1]!; i++) {
      expect(lines[i]!.startsWith('    ')).toBe(true);
    }
  });

  it('markdown-table-cells-escape-pipes: pipes inside table cells are escaped with backslash', () => {
    const pipeReport: Report = {
      ...sampleReport,
      chokepoints: [
        {
          nodeId: 'node_test',
          reach: 5,
          label: 'app | worker',
          score: 5.0,
        },
      ],
      diagnostics: [
        {
          code: 'TEST_DIAG',
          message: 'Error with pipe | in message',
          severity: 'warning',
          file: 'test.ts',
          line: 1,
        },
      ],
    };
    const md = renderMarkdownReport(pipeReport);
    expect(md).toContain('`app \\| worker`');
    expect(md).toContain('Error with pipe \\| in message');
  });
});
