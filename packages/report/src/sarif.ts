import { Report, FindingSeverity, compareCodepoints, stableStringify } from '@timebomb/schema';

export interface SarifPhysicalLocation {
  artifactLocation: { uri: string };
  region: {
    startLine: number;
    endLine: number;
    snippet?: { text: string };
  };
}

export interface SarifResult {
  ruleId: string;
  level: 'error' | 'warning' | 'note';
  message: { text: string };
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

export function renderSarifReport(report: Report): SarifLog {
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

    const locations = f.evidence.map((ev) => ({
      physicalLocation: {
        artifactLocation: { uri: ev.file.replace(/\\/g, '/').replace(/^\.\//, '') },
        region: {
          startLine: ev.startLine,
          endLine: ev.endLine,
          snippet: ev.snippet ? { text: ev.snippet } : undefined,
        },
      },
    }));

    sarifResults.push({
      ruleId: f.detectorId,
      level: mapSeverityToSarif(f.severity),
      message: {
        text: `${f.evidence[0]?.message ?? f.remediation.suggestion}${
          f.detonatesAt ? ` (detonates on ${f.detonatesAt})` : ''
        }`,
      },
      locations,
      fixes: [
        {
          description: { text: f.remediation.suggestion },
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

      sarifResults.push({
        ruleId: d.code,
        level: d.severity === 'error' ? 'error' : d.severity === 'warning' ? 'warning' : 'note',
        message: { text: d.message },
        locations: d.file
          ? [
              {
                physicalLocation: {
                  artifactLocation: { uri: d.file.replace(/\\/g, '/').replace(/^\.\//, '') },
                  region: {
                    startLine: d.line ?? 1,
                    endLine: d.line ?? 1,
                  },
                },
              },
            ]
          : [],
      });
    }
  }

  return {
    $schema:
      'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'Timebomb',
            version: '1.1.0',
            informationUri: 'https://github.com/timebomb-dev/timebomb',
            rules: Array.from(ruleMap.values()).sort((a, b) => compareCodepoints(a.id, b.id)),
          },
        },
        invocations: [
          {
            executionSuccessful: true,
            toolExecutionNotifications: (report.diagnostics ?? []).map((d) => ({
              message: { text: d.message },
              level:
                d.severity === 'error' ? 'error' : d.severity === 'warning' ? 'warning' : 'note',
              descriptor: { id: d.code },
            })),
          },
        ],
        results: sarifResults,
      },
    ],
  };
}

export function renderSarifJson(report: Report): string {
  return stableStringify(renderSarifReport(report), 2);
}
