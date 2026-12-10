import { Report, TimebombGraph, stableStringify } from '@timebomb/schema';

export function renderHtmlReport(report: Report, graph?: TimebombGraph): string {
  const jsonReport = stableStringify(report);
  const jsonGraph = stableStringify(graph ?? { nodes: [], edges: [] });

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Timebomb Report - ${report.repoRef}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; padding: 2rem; background: #0f172a; color: #f8fafc; }
    .container { max-width: 1000px; margin: 0 auto; }
    h1 { color: #f43f5e; display: flex; align-items: center; gap: 0.5rem; }
    .badge { padding: 0.2rem 0.6rem; border-radius: 4px; font-size: 0.8rem; font-weight: bold; }
    .badge-critical { background: #e11d48; color: white; }
    .badge-high { background: #f97316; color: white; }
    .badge-medium { background: #eab308; color: black; }
    .badge-low { background: #3b82f6; color: white; }
    .stats-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 1rem; margin: 2rem 0; }
    .card { background: #1e293b; border-radius: 8px; padding: 1.2rem; border: 1px solid #334155; }
    .stat-val { font-size: 2rem; font-weight: bold; color: #38bdf8; }
    table { width: 100%; border-collapse: collapse; margin-top: 1rem; }
    th, td { text-align: left; padding: 0.75rem; border-bottom: 1px solid #334155; }
    th { background: #1e293b; color: #94a3b8; }
    pre { background: #090d16; padding: 0.5rem; border-radius: 4px; overflow-x: auto; color: #a5f3fc; }
  </style>
</head>
<body>
  <div class="container">
    <h1>💣 Timebomb Scan Report</h1>
    <p>Repository: <strong>${report.repoRef}</strong> | Clock: <strong>${report.clock.now}</strong></p>
    
    <div class="stats-grid">
      <div class="card">
        <div>Nodes</div>
        <div class="stat-val">${report.graphStats.nodeCount}</div>
      </div>
      <div class="card">
        <div>Edges</div>
        <div class="stat-val">${report.graphStats.edgeCount}</div>
      </div>
      <div class="card">
        <div>Findings</div>
        <div class="stat-val" style="color: #f43f5e;">${report.findings.length}</div>
      </div>
      <div class="card">
        <div>Chokepoints</div>
        <div class="stat-val" style="color: #fb923c;">${report.chokepoints.length}</div>
      </div>
    </div>

    <h2>Findings</h2>
    <table>
      <thead>
        <tr>
          <th>Detector</th>
          <th>Severity</th>
          <th>Detonates At</th>
          <th>Location</th>
          <th>Remediation</th>
        </tr>
      </thead>
      <tbody>
        ${report.findings
          .map(
            (f) => `
          <tr>
            <td><code>${f.detectorId}</code></td>
            <td><span class="badge badge-${f.severity}">${f.severity.toUpperCase()}</span></td>
            <td>${f.detonatesAt ? f.detonatesAt.split('T')[0] : 'Indefinite'}</td>
            <td><code>${f.evidence[0]?.file}:${f.evidence[0]?.startLine}</code></td>
            <td>${f.remediation.suggestion}</td>
          </tr>
        `,
          )
          .join('')}
      </tbody>
    </table>

    <script id="timebomb-report-data" type="application/json">${jsonReport}</script>
    <script id="timebomb-graph-data" type="application/json">${jsonGraph}</script>
  </div>
</body>
</html>`;
}
