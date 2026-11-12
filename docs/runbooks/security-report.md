# DRAFT (agent-prepared; requires human review before use)

# Runbook: Handling Inbound Security Reports & Vulnerabilities

This runbook defines the process for receiving, triaging, mitigating, and disclosing security vulnerabilities reported against the Timebomb static analyzer, GitHub Action, CLI, web viewer, or edge services. See also [`SECURITY.md`](../../SECURITY.md).

## Maintainer Roles & Responsibilities

- **Security Lead**: `HUMAN: security lead handle`
- **Security Engineering Backup**: `HUMAN: security backup handle`
- **Target Initial Response SLA**: `HUMAN: target initial response time (e.g. 24 hours)`
- **Target Remediation Window**: `HUMAN: target fix window (e.g. 14 days for critical, 30 days for high)`

---

## Step 1: Intake & Secure Channel

1. Reports arrive through the coordinated disclosure channel specified in `SECURITY.md`:
   - Preferred: GitHub Private Vulnerability Reporting (PVR).
   - Email: `HUMAN: security disclosure email address (e.g. security@timebomb.dev)`.
2. Encrypt sensitive communication using PGP key: `HUMAN: link to maintainer PGP public key fingerprint`.
3. Immediately acknowledge receipt within the target SLA.

## Step 2: Triage & Severity Assessment

1. Reproduce the report in a network-denied, isolated sandbox environment (`sudo unshare -n` or container).
2. Assess impact against Timebomb's core security invariants:
   - **EXEC-1 Violation**: Does scanned code execute or trigger untrusted subprocesses?
   - **NET-1 Violation**: Does scan time trigger outbound network calls or socket connections?
   - **ReDoS / Resource Exhaustion**: Does crafted input bypass linear scaling budgets?
   - **Privilege Escalation / Path Traversal**: Does input escape root boundary?
3. Assign CVSS v3.1 severity rating and internal priority: `Critical`, `High`, `Medium`, or `Low`.

## Step 3: Mitigation & Collaborative Patching

1. Open a temporary private GitHub Security Advisory (GHSA).
2. Invite the reporter to collaborate on the private advisory workspace.
3. Author fix with failing regression test in a private branch.
4. Run full quality gates: `pnpm build`, `pnpm typecheck`, `pnpm typecheck:strict`, `pnpm format:check`, `pnpm test`, and `npx vitest run test/`.

## Step 4: CVE Assignment & Coordinated Disclosure

1. **CVE Issuance Policy**: `HUMAN: policy on whether Timebomb issues CVEs via GitHub CNA or MITRE`.
2. Coordinate public disclosure date with the reporter (standard 90-day embargo unless active exploitation is observed).
3. Draft advisory release notes and mitigation guidance.

## Step 5: Release & Publication

1. Merge patch into `main` and tag official release (e.g. `v1.1.1`).
2. Publish GitHub Security Advisory with CVE reference.
3. Credit reporter in release notes (unless anonymity was requested).
4. Conduct internal post-mortem and archive incident report in `HUMAN: internal security records repository`.
