# ADR 010: Web Viewer & Edge App Architecture (Option A: Precomputed-Only)

- **Status**: Accepted
- **Date**: 2026-12-10
- **Phase**: R22

## Context

Serving Timebomb blast-radius visualizations, badges, and OG cards for public GitHub repositories in serverless/edge workers and browser viewers must operate without trusting remote code, exposing SSRF primitives, or requiring heavy native dependencies in edge runtimes that lack `node:fs`.

## Decision

We adopt **Option A (Precomputed-Only)** for `apps/edge` and `apps/web`:

1. Edge routes (`/badge`, `/badge.json`, `/card`, `/swap`, `/healthz`) render deterministic SVGs and Shields.io JSON strictly from precomputed scan outputs/query parameters and canonicalized GitHub repository coordinates.
2. URL-swap strictly allows `https://github.com/<owner>/<repo>` coordinates, rejects non-GitHub hosts, private/loopback IP ranges, userinfo, custom ports, unicode lookalikes, reserved GitHub paths, and preserves uniform 404 responses for private/unavailable repositories.
3. No on-demand archive cloning or remote code execution occurs in the edge runtime; archive validation helpers (`validateArchiveEntry`) reject zip-slip traversal, symlinks, and bomb expansion ratios for any precomputed artifact pipeline.
4. `packages/core/src/file-provider.ts` defines a storage-agnostic `FileProvider` abstraction (`InMemoryFileProvider`) cleanly decoupled from `node:fs` for future serverless or browser portability.

## Alternatives Rejected

- **Option B (On-demand worker queue scanning)**: Rejected due to untrusted-tarball DOS exposure, abuse vectors, and operational queue overhead in 0.x.
- **Option C (Full in-browser scanning)**: Deferred; current `TB-CERT-001` ASN.1/PEM parsing runs offline in CLI/CI while browser viewer consumes precomputed `report.json` / `graph.json` offline under strict `connect-src 'none'` CSP.

## Risks

- Unknown repositories that have not published Timebomb CI artifacts receive URL-swap viewer instructions rather than instant remote scans.
