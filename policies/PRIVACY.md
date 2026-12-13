# DRAFT (agent-prepared; requires human review before use)

# Timebomb Privacy Policy & Data Architecture

This document details the data handling, privacy guarantees, and telemetry policies for Timebomb core analyzer packages, CLI, GitHub Action, web viewer, and edge badge services.

## 1. Core Static Analyzer: Zero Telemetry & Client-Side Execution

Timebomb is designed from the ground up for strict privacy and data confidentiality:

- **Zero Telemetry**: The Timebomb static analyzer (`@rehan-shashi/timebomb`, `@rehan-shashi/timebomb-core`, and all detectors/extractors) contains **zero tracking, zero analytics, zero crash reporting, and zero telemetry**.
- **Client-Side Only**: All repository scanning, AST parsing, graph extraction, and reach calculation happen entirely on the local machine or CI runner where Timebomb is invoked. Scanned code, file paths, repository contents, and findings are **never uploaded or transmitted** to any remote server or service.
- **NET-1 Guarantee**: Scanners operate under an absolute zero-network invariant at scan time. Network requests during scanning are architecturally blocked and audited in CI.
- **No User Accounts or Cookies**: The analyzer requires no user registration, API keys, or accounts.

## 2. Edge Services Architecture (`apps/edge/src`)

The edge service (`timebomb-edge`, hosted in `apps/edge/src`) generates SVG status badges and countdown cards from URL parameters.

### Audit of Edge Code & Zero Logging

An audit of all source files in `apps/edge/src` confirms that the edge service operates with **zero logging** of user or repository data:

- **`apps/edge/src/router.ts`**: Pure routing dispatcher matching `/badge.svg`, `/card.svg`, `/swap`, and `/healthz`. Performs no request logging, no access logs, and no analytics collection.
- **`apps/edge/src/badge.ts`**: Reads search parameters (`days`, `count`, `label`, `color`), invokes pure SVG renderer `@rehan-shashi/timebomb-card`, and returns a caching SVG response (`public, max-age=3600`). Zero persistent writes, zero database connections, and zero console/file logging.
- **`apps/edge/src/card.ts`**: Reads query parameters (`detector`, `detonatesAt`, `days`, `severity`, `hardReach`, `degradedReach`, `repo`, `title`), invokes SVG card renderer, and returns SVG response (`public, max-age=86400`). Zero logging.
- **`apps/edge/src/swap.ts`**: URL sanitization utility that returns repository coordinates and a `/viewer` link. Zero logging.

**Conclusion**: The edge service performs **zero logging**, stores zero personal data, records no IP addresses, sets no cookies, and maintains no database of scanned repositories.

## 3. Data Retention & Hosting Operations

- **Edge Operational Retention**: `HUMAN: specify cloudflare/fastly edge provider retention window for standard CDN network metrics (e.g. 24 hours anonymized edge server access logs)`.
- **Repository Data**: Timebomb maintains no central database of repository code, findings, or graph topologies.
- **Contact for Privacy Inquiries**: `HUMAN: privacy contact email address (e.g. privacy@timebomb.dev)`.
