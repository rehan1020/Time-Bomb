import zlib from 'node:zlib';
import {
  Report,
  FindingSeverity,
  compareCodepoints,
  stableStringify,
} from '@rehan-shashi/timebomb-schema';
import {
  redactReport,
  encodeSarifUri,
  capSnippet,
  sanitizeForTerminal,
} from '@rehan-shashi/timebomb-redact';

export interface SarifPhysicalLocation {
  artifactLocation: { uri: string };
  region: {
    startLine: number;
    endLine: number;
    startColumn?: number;
    snippet?: { text: string };
  };
}

export interface SarifResult {
  ruleId: string;
  level: 'error' | 'warning' | 'note';
  message: { text: string };
  partialFingerprints?: Record<string, string>;
  locations: Array<{ physicalLocation: SarifPhysicalLocation }>;
  fixes?: Array<{
    description: { text: string };
  }>;
}

export interface SarifNotification {
  message: { text: string };
  level: 'error' | 'warning' | 'note';
  descriptor?: { id: string };
}

export interface SarifInvocation {
  executionSuccessful: boolean;
  toolExecutionNotifications?: SarifNotification[];
}

export interface SarifLog {
  $schema: string;
  version: string;
  runs: Array<{
    tool: {
      driver: {
        name: string;
        version: string;
        informationUri: string;
        rules: Array<{
          id: string;
          name: string;
          shortDescription: { text: string };
          helpUri?: string;
        }>;
      };
    };
    automationDetails?: { id: string };
    invocations?: SarifInvocation[];
    results: SarifResult[];
  }>;
}

function mapSeverityToSarif(severity: FindingSeverity): 'error' | 'warning' | 'note' {
  switch (severity) {
    case 'critical':
    case 'high':
      return 'error';
    case 'medium':
      return 'warning';
    case 'low':
    case 'info':
    default:
      return 'note';
  }
}

export interface SarifOptions {
  maxResults?: number;
  maxRules?: number;
  maxGzipBytes?: number;
}

export function renderSarifReport(rawReport: Report, options?: SarifOptions): SarifLog {
  const report = redactReport(rawReport);
  const maxResults = options?.maxResults ?? 5000;
  const maxRules = options?.maxRules ?? 1000;
  const maxGzipBytes = options?.maxGzipBytes ?? 10 * 1024 * 1024;
  const ruleMap = new Map<
    string,
    { id: string; name: string; shortDescription: { text: string }; helpUri?: string }
  >();
  const sarifResults: SarifResult[] = [];

  for (const f of report.findings) {
    if (!ruleMap.has(f.detectorId)) {
      ruleMap.set(f.detectorId, {
        id: f.detectorId,
        name: f.detectorId,
        shortDescription: { text: `Timebomb detector ${f.detectorId}` },
        helpUri: f.remediation.docsUrl,
      });
    }

    const locations = f.evidence.map((ev) => {
      const startLine = Math.max(1, Math.trunc(ev.startLine || 1));
      const endLine = Math.max(startLine, Math.trunc(ev.endLine || startLine));
      return {
        physicalLocation: {
          artifactLocation: { uri: encodeSarifUri(ev.file) },
          region: {
            startLine,
            endLine,
            startColumn: 1,
            snippet: ev.snippet ? { text: capSnippet(ev.snippet, 200) } : undefined,
          },
        },
      };
    });

    const baseMsg = sanitizeForTerminal(
      f.evidence[0]?.message || f.remediation.suggestion || `Timebomb finding ${f.detectorId}`,
    );
    const fullMsg = `${baseMsg}${f.detonatesAt ? ` (detonates on ${f.detonatesAt})` : ''}`;
    const cappedMsg = fullMsg.length > 2000 ? fullMsg.slice(0, 1985) + ' ...[truncated]' : fullMsg;

    sarifResults.push({
      ruleId: f.detectorId,
      level: mapSeverityToSarif(f.severity),
      message: {
        text: cappedMsg || `Timebomb finding ${f.detectorId}`,
      },
      partialFingerprints: {
        'timebombFindingId/v1': f.id,
      },
      locations,
      fixes: [
        {
          description: {
            text: sanitizeForTerminal(f.remediation.suggestion) || 'Review and remediate finding',
          },
        },
      ],
    });
  }

  // Include diagnostics in SARIF results & notifications
  if (report.diagnostics) {
    for (const d of report.diagnostics) {
      if (!ruleMap.has(d.code)) {
        ruleMap.set(d.code, {
          id: d.code,
          name: d.code,
          shortDescription: { text: `Timebomb diagnostic ${d.code}` },
        });
      }

      const diagLine = Math.max(1, Math.trunc(d.line ?? 1));
      sarifResults.push({
        ruleId: d.code,
        level: d.severity === 'error' ? 'error' : d.severity === 'warning' ? 'warning' : 'note',
        message: { text: sanitizeForTerminal(d.message) || `Diagnostic ${d.code}` },
        locations: d.file
          ? [
              {
                physicalLocation: {
                  artifactLocation: { uri: encodeSarifUri(d.file) },
                  region: {
                    startLine: diagLine,
                    endLine: diagLine,
                    startColumn: 1,
                  },
                },
              },
            ]
          : [],
      });
    }
  }

  const truncatedResultsCount = Math.max(0, sarifResults.length - maxResults);
  const boundedResults =
    truncatedResultsCount > 0 ? sarifResults.slice(0, maxResults) : sarifResults;

  const sortedRules = Array.from(ruleMap.values()).sort((a, b) => compareCodepoints(a.id, b.id));
  const boundedRules = sortedRules.slice(0, maxRules);

  const notifications: SarifNotification[] = (report.diagnostics ?? []).map((d) => ({
    message: { text: d.message },
    level: d.severity === 'error' ? 'error' : d.severity === 'warning' ? 'warning' : 'note',
    descriptor: { id: d.code },
  }));
  if (report.incomplete) {
    notifications.push({
      message: {
        text: `Incomplete scan: ${report.incompleteReasons?.join(', ') || 'SCAN_BUDGET_REACHED'}`,
      },
      level: 'warning',
      descriptor: { id: 'INCOMPLETE_SCAN' },
    });
  }
  if (truncatedResultsCount > 0) {
    notifications.push({
      message: {
        text: `SARIF results deterministically truncated at ${maxResults} (${truncatedResultsCount} omitted)`,
      },
      level: 'warning',
      descriptor: { id: 'SARIF_RESULTS_TRUNCATED' },
    });
  }

  let log: SarifLog = {
    $schema:
      'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'Timebomb',
            version: '1.7.0',
            informationUri: 'https://github.com/timebomb-dev/timebomb',
            rules: boundedRules,
          },
        },
        automationDetails: {
          id: `timebomb/scan/${sanitizeForTerminal(report.repoRef || 'repository')}`,
        },
        invocations: [
          {
            executionSuccessful: !report.incomplete,
            toolExecutionNotifications: notifications,
          },
        ],
        results: boundedResults,
      },
    ],
  };

  // Respect GitHub SARIF compressed upload size ceiling deterministically
  let gzSize = zlib.gzipSync(Buffer.from(stableStringify(log, 2), 'utf-8')).byteLength;
  while (gzSize > maxGzipBytes && log.runs[0]!.results.length > 1) {
    const halved = Math.max(1, Math.floor(log.runs[0]!.results.length / 2));
    log.runs[0]!.results = log.runs[0]!.results.slice(0, halved);
    gzSize = zlib.gzipSync(Buffer.from(stableStringify(log, 2), 'utf-8')).byteLength;
  }

  return log;
}

export function renderSarifJson(report: Report): string {
  return stableStringify(renderSarifReport(report), 2);
}
