# ADR 008: External Content-Hash Parse Cache (DET-2 & SEC-1)

- **Status**: Accepted
- **Date**: 2026-12-10
- **Phase**: R19

## Context

Large repositories (10k+ files) incur repeated file-parsing overhead across incremental runs (such as PR diffs or local developer watch/re-scan cycles). Caching parsed AST structures can speed up unchanged files, provided that:

1. Cold vs warm scan outputs remain byte-identical (`DET-1`, `DET-2`).
2. Cache files are never written inside the scanned repository tree.
3. Cache corruption or partial writes from concurrent processes fail soft cleanly.
4. Secret-bearing files (`PRIVATE KEY`, cloud tokens, JWTs) are never persisted unredacted or confused across redaction policies (`SEC-1`).

## Decision

We implement `DiskParseCache` (`packages/core/src/parse-cache.ts`) with the following hard guarantees:

1. **Out-of-repo storage only**: The cache directory must live strictly outside `repoPath` (`TBE-CACHE-DIR` error if equal to or nested inside `repoPath`). Cache is opt-in via `--cache-dir <dir>` and can be explicitly disabled with `--no-cache`.
2. **Composite cache key**: Keyed by SHA-256 of `(formatVersion, canonicalRelativePath, contentSha256, schemaVersion, configHash, eolSnapshotId)`. Any config, tool, or EOL snapshot change invalidates affected keys cleanly without stale hits.
3. **Atomic writes & checksum validation**: Cache writes go to a PID-scoped temporary file and use `fs.renameSync` for atomic publication. Every entry embeds a SHA-256 checksum over `(formatVersion, key, payload)`. Reads that fail JSON parsing or checksum verification fall back silently to fresh parsing.
4. **No secret persistence**: Files matching secret patterns (`PRIVATE KEY`, AWS keys, GitHub tokens, Slack tokens, Stripe keys, JWT shapes) return an undefined cache key and are never written to the disk cache, preventing `SEC-1` leaks and redacted-vs-unredacted drift.

## Alternatives Rejected

- **In-repo `.timebomb-cache/` directory**: Rejected because writing into the scanned repo pollutes git working trees and violates `SEC-1` / read-only container mount compatibility.
- **SQLite / native leveldb dependency**: Rejected to avoid native binary build dependencies across Windows/macOS/Linux and supply-chain overhead.

## Risks

- Very large cache directories across many commits require periodic OS temp cleanup; atomic per-key JSON files remain isolated and trivial to prune.
