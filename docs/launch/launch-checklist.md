# DRAFT (agent-prepared; requires human review before use)

# Timebomb Public Launch Readiness Checklist

This checklist tracks all legal, security, documentation, release engineering, and community tasks required before the public launch of Timebomb.

All launch gates are currently **NOT DONE** pending human execution and review.

---

## 1. Legal & Intellectual Property

- [ ] **Name Clearance Worksheet**: Complete all registry, domain, and trademark searches in [`docs/launch/name-clearance.md`](name-clearance.md). (Owner: HUMAN)
- [ ] **License Review**: Verify Apache-2.0 / MIT license terms across all 14 packages and bundled dependencies. (Owner: HUMAN)
- [ ] **Takedown Policy**: Review and publish [`policies/TAKEDOWN.md`](../../policies/TAKEDOWN.md). (Owner: HUMAN)
- [ ] **Privacy Policy**: Review and publish [`policies/PRIVACY.md`](../../policies/PRIVACY.md) confirming zero logging on edge. (Owner: HUMAN)
- [ ] **Contributor License Agreement (CLA) / DCO**: Decide and configure Developer Certificate of Origin (DCO) or CLA bot on GitHub. (Owner: HUMAN)

## 2. Security & Infrastructure

- [ ] **Security Disclosure Runbook**: Finalize contact details in [`docs/runbooks/security-report.md`](../runbooks/security-report.md) and [`SECURITY.md`](../../SECURITY.md). (Owner: HUMAN)
- [ ] **Network-Denied CI Gate Verification**: Verify green execution of Linux `net-denied-scan` (`sudo unshare -n`) job in GitHub Actions. (Owner: HUMAN)
- [ ] **Process-Launch Determinism Gate**: Verify green execution of `determinism-matrix` across 4 OS/locale legs. (Owner: HUMAN)
- [ ] **npm 2FA & Provenance**: Enforce 2FA and configure GitHub Actions automated npm provenance attestation for publishing `@timebomb/*`. (Owner: HUMAN)
- [ ] **Audit Supply Chain**: Run `pnpm audit` and ensure zero high/critical vulnerabilities in transitive dev dependencies. (Owner: HUMAN)

## 3. Documentation & Methodology

- [ ] **Public Methodology**: Review [`docs/launch/methodology-public.md`](methodology-public.md). (Owner: HUMAN)
- [ ] **Pilot Corpus Execution**: Clone 20-30 public repositories, run `pnpm pilot:scan`, label findings, and run `pnpm pilot:summarize` per [`docs/pilot-runbook.md`](../pilot-runbook.md). (Owner: HUMAN)
- [ ] **Corpus Publication Sign-off**: Complete all checklist items in [`docs/corpus-publication-gate.md`](../corpus-publication-gate.md). (Owner: HUMAN)
- [ ] **Prior Art & Differentiation**: Review [`docs/launch/prior-art.md`](prior-art.md) and confirm kill criterion not triggered. (Owner: HUMAN)
- [ ] **README Polish**: Review root `README.md` and documentation links for public clarity. (Owner: HUMAN)

## 4. Release Engineering & Distribution

- [ ] **Release Tagging**: Tag official v1.0.0 or v1.1.0 semantic version release on `main`. (Owner: HUMAN)
- [ ] **npm Publish**: Publish `@rehan-shashi/timebomb-schema`, `@rehan-shashi/timebomb-core`, `@rehan-shashi/timebomb-parsers`, `@rehan-shashi/timebomb-detectors`, `@rehan-shashi/timebomb-extractors`, `@rehan-shashi/timebomb-graph`, `@rehan-shashi/timebomb-scoring`, `@rehan-shashi/timebomb-report`, `@rehan-shashi/timebomb-card`, `@rehan-shashi/timebomb`, and `@rehan-shashi/timebomb-action`. (Owner: HUMAN)
- [ ] **GitHub Action Release**: Tag `@rehan-shashi/timebomb-action` commit and publish to GitHub Actions Marketplace. (Owner: HUMAN)
- [ ] **Edge Badge Deployment**: Deploy `apps/edge` to global serverless edge provider with caching rules configured. (Owner: HUMAN)

## 5. Community & Launch Announcement

- [ ] **Show HN Submission**: Review [`docs/launch/show-hn-draft.md`](show-hn-draft.md) with real pilot numbers and submit. (Owner: HUMAN)
- [ ] **Announcement Post**: Review [`docs/launch/post-draft.md`](post-draft.md) and publish to project blog / Medium / dev.to. (Owner: HUMAN)
- [ ] **Discussion Monitoring**: Maintainer on-call schedule for responding to Show HN comments and GitHub issues during the first 48 hours. (Owner: HUMAN)

---

## Sign-off & Launch Decision

- **Launch Coordinator**: `HUMAN: launch coordinator name`
- **Technical Lead Sign-off**: `HUMAN: technical lead name`
- **Target Launch Date**: `HUMAN: target launch date`
- **Go / No-Go Decision**: `HUMAN: GO or NO-GO`
