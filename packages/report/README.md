# @rehan-shashi/timebomb-report

Formatters and emitters for Timebomb scan results.

## Supported Formats

- **Markdown (`renderMarkdownReport`)**: Human-readable scan summaries with tables, countdowns, and blast radius.
- **JSON (`renderJsonReport`)**: Stable, machine-readable structured report.
- **SARIF (`renderSarifReport`)**: Static Analysis Results Interchange Format (v2.1.0) for GitHub Advanced Security and IDE integrations.
- **HTML (`renderHtmlReport`)**: Standalone interactive HTML report with embedded JSON report and graph data payloads.
