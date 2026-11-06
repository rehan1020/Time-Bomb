# @timebomb/cli

Command-line interface and execution pipeline for Timebomb static analyzer.

## Commands

- `scan [path]`: Run full 8-stage pipeline, write report and dependency graph (`timebomb.graph.json`).
- `explain <finding-id>`: Print deep blast-radius tree and causal evidence paths for a specific finding.
- `whatif <node> [--date D]`: Simulate hypothetical failure of a node or all temporal items detonating by date.
- `why-critical <entry>`: Reverse traversal to identify ranked latent failure sources compromising an entry point.
- `chokepoints [--top N]`: Rank single points of failure (SPOFs) by downstream reach.
- `diff <base> <head>`: Compare two reports or scans and show failure/reach deltas (powers PR comment bot).

## Global Options

- `--now <ISO-date>`: Injected simulated clock timestamp.
- `--format <fmt>`: Report format (`markdown`, `json`, `sarif`, `html`).
- `--config <path>`: Custom configuration file path.
- `--min-confidence <conf>`: Minimum detector confidence (`exact` or `heuristic`).
- `--fail-on <severity>`: Exit code 1 if findings meet or exceed severity (`critical`, `high`, `medium`, `low`).
- `--output <file>`: Output file destination.
