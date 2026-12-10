# DRAFT (agent-prepared; requires human review before use)

# Gate: Public Release Criteria for Corpus Pilot Benchmarks

This gate establishes the mandatory quality and governance preconditions that must be satisfied and signed off by maintainers before any pilot benchmark results, precision percentages, or confusion matrices can be published in documentation, blog posts, or marketing materials.

## Mandatory Preconditions Checklist

All items below must be verified and checked by human maintainers:

- [ ] **Minimum Repository Diversity**: The pilot corpus contains at least 20 distinct repositories representing at least 3 major programming languages (e.g. TypeScript, Python, Go) and deployment formats (Docker, Compose).
- [ ] **Dual-Reviewer Consistency**: At least `HUMAN: percentage of sample (e.g. 20%)` of labeled findings were independently dual-labeled by a second reviewer, with an inter-annotator agreement (Cohen's kappa) of >= `HUMAN: minimum kappa threshold (e.g. 0.85)`.
- [ ] **Minimum Statistical Sample**: Every detector claimed as `stable` has at least **30** independently labeled finding instances across the corpus (fewer than 30 must carry the `insufficient data` label alongside Wilson 95% confidence intervals).
- [ ] **GitHub Terms & Scraping Ethics Review**: `HUMAN: confirm shallow cloning rate limits, GitHub Terms of Service compliance, and public-metrics opt-out handling.`
- [ ] **Strict Precision Threshold**: Every `stable` detector achieves >= `HUMAN: threshold percentage (e.g. 80%)` strict precision (`tp / (tp + fp + benign-tp)`). Any detector falling below threshold is marked `experimental` or excluded from defaults.
- [ ] **Opt-Out Compliance**: Confirmed that zero repositories in the evaluation set had placed a `.timebomb-pilot-opt-out` or `opt-out.txt` file, and no outstanding takedown requests are pending.
- [ ] **Zero Synthetic Test Data**: Evaluations are run against real cloned public repositories, not local artificial fixtures or synthetic test cases.
- [ ] **Exact Clock Pinning**: All pilot runs used the exact pinned simulated clock (`2026-12-10T00:00:00.000Z`) and recorded the exact git commit SHAs of every scanned repository.

---

## Maintainer Sign-off

No pilot figures or precision claims may be referenced in public communications without the explicit written approval below:

- **Primary Evaluator**: `HUMAN: evaluator name, signature, and date`
- **Secondary Reviewer**: `HUMAN: reviewer name, signature, and date`
- **Project Lead Approval**: `HUMAN: project lead name, signature, and date`
- **Final Decision**: `HUMAN: APPROVED FOR PUBLICATION or REJECTED`
