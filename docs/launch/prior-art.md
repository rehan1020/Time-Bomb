# DRAFT (agent-prepared; requires human review before use)

# Launch Worksheet: Prior Art Survey & Differentiation Analysis

This document evaluates prior art across static temporal analysis, blast-radius propagation, EOL detectors, and certificate monitors to confirm differentiation and novelty.

## Kill Criterion

> **Kill Criterion**: If an existing tool or published paper already performs byte-identical, deterministic blast-radius reach propagation for latent temporal failures across mixed multi-language infrastructure boundaries (Cert -> Container Image -> Compose Service -> Source Code Import -> HTTP Endpoint) under zero runtime execution and zero network access, Timebomb's core technical differentiation claim must be revised before public launch.

---

## Prior Art Evaluation Matrix

| Category                      | Representative Tools / Projects                      | Venues Surveyed                           | Overlap & Technical Boundary                                              | Differentiation Verdict / Search Notes                                                                                                                                  |
| ----------------------------- | ---------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Static Temporal Analyzers** | Semgrep, CodeQL, SonarQube                           | GitHub, Academic papers (ACM, IEEE)       | Ast-based pattern matching; rule-based query engines for static patterns. | `HUMAN: verify query overlap; traditional engines flag patterns locally but do not propagate multi-layer reach across docker/compose boundaries`                        |
| **Blast-Radius Propagators**  | Dependabot, Snyk Reachability, Backstage             | Commercial security scanners, GitHub docs | Software Bill of Materials (SBOM) call-graph reachability for known CVEs. | `HUMAN: verify reachability models; CVE reachability focuses on function invocation of vulnerable dependencies, not calendar-driven multi-layer cascades`               |
| **EOL Detectors**             | endoflife.date CLI, Trivy, Grype                     | Container vulnerability scanners          | Container base-image OS and runtime EOL checks against offline catalogs.  | `HUMAN: verify EOL tool boundaries; container scanners report base OS EOL as a flat vulnerability without tracing impact to public service endpoints`                   |
| **Certificate Monitors**      | cert-manager, SSL Labs, Datadog TLS monitor          | Infrastructure monitoring, K8s operators  | Runtime network probing or in-cluster TLS expiry alerting.                | `HUMAN: verify runtime vs static boundaries; existing monitors probe live ports over network, while Timebomb inspects committed X.509 certs statically without network` |
| **Academic Research**         | Temporal logic checkers, Model checkers (TLA+, SPIN) | IEEE S&P, USENIX Security, PLDI           | Formal verification of temporal specifications and state transitions.     | `HUMAN: verify academic literature; formal model checking requires formal models, not automated zero-config monorepo static scanning`                                   |

## Review & Sign-off

- **Research Lead**: `HUMAN: research maintainer name`
- **Sign-off Date**: `HUMAN: date prior art review completed`
- **Kill Criterion Status**: `HUMAN: confirm kill criterion not triggered`
