# Timebomb Analysis Scope & Known Limitations

This document defines the exact static analysis boundaries of Timebomb per **ADR 001** and **ADR 007** so users never misinterpret scope or confidence.

---

## 1. Module-Level Reach Granularity

- Code dependency edges (`imports`, `entrypoints`, `env`) operate at **module (file) granularity**, NOT function-level call-graph inference.
- An edge `endpoint -> module A -> module B -> asset` indicates that `endpoint` is declared in a module that imports `module B` (directly or through barrels/re-exports), which depends on the expiring or broken asset.
- Dynamic `import(expr)`, `require(variable)`, `importlib.import_module(...)`, `eval()`, and `new Function()` cannot be resolved statically without executing code (**EXEC-1**); Timebomb emits explicit diagnostics (`UNRESOLVED_DYNAMIC_IMPORT`, `UNRESOLVED_DYNAMIC_CALL`) instead of inventing edges.
- Every `Impact` sets `lowerBound: true` because unobserved dynamic paths may exist outside static imports.

## 2. Cross-Language & Infrastructure Boundaries

- **Frontend-to-Backend HTTP/gRPC calls**: Cross-service network calls (`fetch('/api/orders')` in React calling an Express service) are **never inferred heuristically**. Model cross-service relationships explicitly via `declaredEdges` in `.timebomb.yml`.
- **Helm & Kustomize**: `helm` and `kustomize` binaries are never executed (**EXEC-1**). Non-templated YAML keys in Helm templates are extracted with `static-heuristic` confidence, and `HELM_TEMPLATE_NOT_RENDERED` / `KUSTOMIZATION_PATCH_UNRESOLVED` diagnostics are emitted.
- **Terraform, Pulumi, CloudFormation, Bicep, Nix, Bazel**: Out of scope for topology extraction. Presence triggers `UNSUPPORTED_TECH_DETECTED` diagnostics and appears in `technologyCoverage.detectedUnanalyzed`.

## 3. Time & Certificate Boundaries

- **Encrypted Keystores (`.p12`, `.pfx`, `.jks`, `.keystore`)**: Not cracked or guessed offline; reported with `UNSUPPORTED_CERT_CONTAINER`.
- **DST Zones (`TB-DST-001`)**: Uses the static vendored transition table (**ADR 006**); never queries host OS `tzdata` or `Intl`.
- **GPS Week Rollover**: Out of scope (**docs/time-semantics.md**).

## 4. Suppression & Parse Errors

- Files with syntax parse errors carry parse diagnostics; any heuristic finding emitted in an error region is explicitly capped at `heuristic` confidence.
