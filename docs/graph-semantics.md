# Timebomb Graph Semantics & Identity Specification

This document defines the core domain semantics, node identities, and dependency direction rules governing Timebomb's temporal blast-radius cascade.

---

## 1. Edge Direction Contract

> **Core Invariant**: An edge directed from $X$ to $Y$ (`from: X`, `to: Y`) strictly means **"$X$ requires $Y$"** ($X \to Y$).
> Consequently, when dependency $Y$ detonates or fails, the failure cascades upward to impact $X$ via **reverse traversal** ($Y \rightsquigarrow X$).

| Relation                            | Edge Direction | Invariant Meaning | Failure Reach Direction           |
| ----------------------------------- | -------------- | ----------------- | --------------------------------- |
| Module $M$ imports Module $N$       | $M \to N$      | $M$ requires $N$  | Failure of $N$ breaks $M$         |
| Module $M$ imports External Dep $D$ | $M \to D$      | $M$ requires $D$  | EOL/vuln of $D$ breaks $M$        |
| Endpoint $E$ handled in Module $M$  | $E \to M$      | $E$ requires $M$  | Detonation in $M$ compromises $E$ |
| Service $S$ runs Image $I$          | $S \to I$      | $S$ requires $I$  | EOL/failure of $I$ breaks $S$     |
| Image $I$ copies Certificate $C$    | $I \to C$      | $I$ requires $C$  | Expiry of $C$ invalidates $I$     |
| Workflow $W$ executes Job $J$       | $W \to J$      | $W$ requires $J$  | Failure of $J$ fails $W$          |
| Job $J$ invokes Action $A$          | $J \to A$      | $J$ requires $A$  | Deprecation of $A$ breaks $J$     |
| Service $S$ depends on Service $T$  | $S \to T$      | $S$ requires $T$  | Outage of $T$ degrades/breaks $S$ |

---

## 2. Node Identity & Emitter Matrix

To maintain **DET-1** (Determinism) and **EVID-1** (Evidence Integrity), every node ID is generated via a canonical typed helper in `@rehan-shashi/timebomb-schema`. Detectors and extractors never invoke raw `createNodeId`. Findings attach directly to extractor-modeled nodes or the enclosing module node.

| Node Type    | Emitters (Extractor / Detector)                                                                                         | Canonical Key / ID Helper                                                         | Scope & Description                                   |
| ------------ | ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `cert`       | `docker.ts`, `helm-k8s.ts` / `TB-CERT-001`                                                                              | `createCertNodeId(relFile, index)`                                                | X.509 certificates in repository files                |
| `key`        | `helm-k8s.ts`, `compose.ts` / `TB-KEY-001`                                                                              | `createKeyNodeId(relFile, index)` or `createSecretNodeId(name, relFile)`          | Tokens, secrets, ConfigMaps, or private keys          |
| `image`      | `docker.ts`, `compose.ts`, `helm-k8s.ts` / `TB-EOL-001`                                                                 | `createImageNodeId(imageRef, declaringFile)`                                      | Container base images and build artifacts             |
| `dependency` | `imports.ts` / `TB-EOL-001`                                                                                             | `createDependencyNodeId(pkgName, declaringFile)`                                  | Runtime or library package dependency                 |
| `module`     | `imports.ts` / `TB-DATE-001`, `TB-DST-001`, `TB-LEAP-001`, `TB-Y2038-001`, `TB-TODO-001`, `TB-LICENSE-001`, key-in-code | `createModuleNodeId(relFile)`                                                     | Source code files (TS, JS, Python)                    |
| `service`    | `compose.ts`, `helm-k8s.ts`                                                                                             | `createServiceNodeId(declaringFile, serviceName)`                                 | Microservices, Compose services, K8s Deployments      |
| `endpoint`   | `entrypoints.ts`, `helm-k8s.ts`                                                                                         | `createEndpointNodeId(relFile, line, methodRoute)`                                | HTTP endpoints, routes, Ingress paths                 |
| `env`        | `env.ts`, `compose.ts`                                                                                                  | `createEnvNodeId(varName, declaringFile)`                                         | Environment variable dependencies                     |
| `workflow`   | `ci.ts` / `TB-GHA-001`                                                                                                  | `createWorkflowNodeId(relFile, name)` or `createActionNodeId(actionRef, relFile)` | CI/CD workflows and action invocations                |
| `job`        | `ci.ts`                                                                                                                 | `createJobNodeId(relFile, jobId)`                                                 | CI/CD pipeline jobs                                   |
| `cron`       | `ci.ts`, `helm-k8s.ts` / `TB-CRON-001`                                                                                  | `createCronNodeId(relFile, cronExpr)`                                             | Scheduled cron jobs and workflow triggers             |
| `external`   | `ci.ts`, `helm-k8s.ts`                                                                                                  | `createExternalNodeId(externalRef, declaringFile)`                                | External services and unmodeled third-party endpoints |

---

## 3. Linkage Rules for Pure Temporal Detectors

Code-construct detectors with no function-level call graph (such as `TB-DATE-001`, `TB-DST-001`, `TB-LEAP-001`, `TB-Y2038-001`, `TB-TODO-001`, `TB-LICENSE-001`, and inline API keys) attach directly to the enclosing file's `module` node via `createModuleNodeId(file.path)`. Exact line numbers and snippets are preserved in the finding's `evidence` records. Synthetic or disconnected "function" nodes are strictly prohibited.

---

## 4. Declared Dependencies & Deterministic Selectors

When dependencies exist across service boundaries, queues, or runtime environments that cannot be statically discovered from AST scans, users declare them in `.timebomb.yml` under `declaredEdges`.

### Selector Syntax

Declared edge endpoints are either an exact canonical Node ID or a deterministic selector:

```
<nodeType>:<repo-relative-path>[#<label>]
```

- `<nodeType>`: A valid node type (`service`, `image`, `module`, `endpoint`, `cert`, `workflow`, `cron`, etc.).
- `<repo-relative-path>`: Normalized forward-slash path relative to the repository root (e.g., `docker-compose.yml`, `src/server.js`).
- `[#<label>]`: Optional label matching the service name, route, or resource label (e.g., `#web`, `#worker`).

### Resolution & Diagnostic Semantics

1. **Deterministic Selection**: Selectors are resolved against all extracted nodes. If multiple nodes match, candidate ties are broken deterministically by sorting by `node.id`, and an ambiguity diagnostic (`DECLARED_EDGE_AMBIGUOUS`) is recorded.
2. **Failure Handling**:
   - Unresolvable endpoints produce a diagnostic (`DECLARED_EDGE_UNRESOLVED`) and fail soft without crashing.
   - Self-loops produce a diagnostic (`DECLARED_EDGE_SELF_LOOP`) and are omitted.
   - Invalid edge kinds produce a diagnostic (`DECLARED_EDGE_INVALID_KIND`) and are omitted.
3. **Pipeline Merging**: In Stage 5 of the analysis pipeline, resolved declared edges are merged into the `GraphStore` with confidence `declared`, evidence file/line pointing to the `.timebomb.yml` entry, and the declared `kind` and `fallback`.

---

## 5. Blast Radius & Reach Definition

In Timebomb's impact propagation model:

- **Reach**: The count of distinct downstream nodes whose failure is caused by the origin node's failure, **strictly excluding the failing origin node itself** (`reach = distinct nodes whose failure is caused by the origin's failure, origin excluded`).
  - `hardReach`: Count of downstream nodes reachable solely through unbroken hard (`requires`) dependency chains.
  - `degradedReach`: Count of downstream nodes reachable through one or more fallback-guarded or degraded (`optional`) dependency edges.
  - Non-blocking dependencies (`observes`) never propagate reach.
- **Entry Points**: The subset of reachable affected nodes that represent external ingress routes, execution entrypoints, or automated triggers (specifically nodes of type `endpoint`, `cron`, or `workflow`).
- **Lower Bound Guarantee (LOWER-1)**: Reach numbers represent a strict lower bound (`lowerBound: true`). Hard and degraded reach are calculated and presented separately.

---

## 6. Dominator Chokepoints & Rename-Aware Diff

- **Dominator Analysis (SPOFs)**: Single points of failure (`chokepoints`) are evaluated using iterative Cooper-Harvey-Kennedy reverse-graph dominators from terminal sink nodes to entry points (`endpoint | cron | workflow`), combined with Tarjan iterative SCC condensation for cycle safety. Nodes that strictly dominate hard (`requires`) paths to entry points rank above optional-only hubs, and redundant parallel diamond branches with alternate paths are excluded.
- **Rename-Aware Diff Matching**: In `timebomb diff`, findings unmatched by hash ID across base and head are matched as moved/renamed (`renamedFindings`) rather than removed+added when they share `(detectorId)` and identical certificate X.509 SHA-256 fingerprint or identical `(detonatesAt, evidence snippet)` with similar file path.
