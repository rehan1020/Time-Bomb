# @rehan-shashi/timebomb

Command-line interface and static analysis pipeline for `timebomb` (provisional name; see the root [README.md](../../README.md)).

## Usage

Run `node packages/cli/dist/bin/timebomb.js --help` for the authoritative flag and command reference (`HUMAN: add npm bin install steps after first publish`).

- **Commands**: `scan [path]`, `explain <finding-id>`, `explain-rule <rule-id>`, `whatif <node> [--date D]`, `why-critical <entry>`, `chokepoints [--top N]`, `diff <base> <head>`
- **Key Options**: `--now <date>`, `--horizon <duration>`, `--format <fmt>`, `--output` (`-o`), `--graph-out <file>` (opt-in only; refuses in-repo writes without `--allow-write-in-repo`), `--repo-ref <ref>`, `--config <path>`, `--baseline <path>`, `--min-confidence <conf>`, `--fail-on <expr>`, `--fail-on-incomplete`, `--include-experimental`, `--cache-dir <dir>`, `--no-cache`, `--workers <n>`, `--quiet` (`-q`), `--debug`, `--timings`, `--watchdog-ms <ms>`, `--help` (`-h`), `--version` (`-v`).

See [README.md](../../README.md) for quickstart, invariants, configuration, and limitations.
