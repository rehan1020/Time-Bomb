# DRAFT (agent-prepared; requires human review before use)

# Show HN Submission Draft

## Title Candidate

`Show HN: Timebomb – Static temporal failure analyzer and blast-radius propagator`

_Alternative_: `Show HN: Timebomb – Detect expiring certs, EOL runtimes, and trace their blast radius`

## Submission URL

`HUMAN: launch URL (e.g. https://github.com/timebomb-dev/timebomb or https://timebomb.dev)`

---

## Submission Body

Hi Hacker News,

We built Timebomb, an open-source static analyzer that detects latent temporal failures—things that work fine today but will deterministically fail as time moves forward—and computes their downstream blast radius through a software repository.

### The Problem

Traditional CI tests systems under the current wall clock. But systems rot silently:

- TLS certificates expire.
- Base images and language runtimes reach EOL.
- Tokens, licenses, or temporal TODO comments reach their cutoff date.
- Cron expressions target nonexistent calendar dates (Feb 30).
- Year 2038 epoch overflows trigger on 32-bit signed integers.

When these trigger, the failure cascades: an expired cert inside a Dockerfile breaks an image build, which breaks a compose service, which compromises public API endpoints.

### How Timebomb Works

1. **Pure Static Analysis**: Timebomb never executes scanned code, never makes network calls, and never uses an LLM.
2. **Clock Injection**: You pass `--now <ISO-date>` to evaluate how your repo behaves at any hypothetical future point in time.
3. **Graph Extraction & Lower-Bound Reach**: It extracts dependency graphs across container copies, compose mounts, module imports, and endpoint routes, then performs reverse traversal to calculate lower-bound reach (hard reach vs. degraded reach).
4. **Byte-Identical Determinism**: Identical repo contents + identical `--now` produce byte-identical reports, SARIF, and dependency graphs across Linux, macOS, and Windows.

### Empirical Validation

We evaluated Timebomb across real open-source repositories using our standardized labeling rubric:

- Overall Strict Precision: `HUMAN: pilot strict precision percentage (e.g. XX%)`
- Overall Lenient Precision: `HUMAN: pilot lenient precision percentage (e.g. YY%)`
- Pilot Corpus Summary: see `docs/corpus-pilot-summary.md` for complete per-detector confusion matrices.

### Trying It Out

You can run it locally with zero configuration:

```bash
npx timebomb scan . --now 2026-12-31T00:00:00Z
```

GitHub Action:

```yaml
- uses: timebomb-dev/timebomb-action@v1
  with:
    now: '2026-12-31T00:00:00Z'
```

Repository: `HUMAN: repository link`  
Documentation: `HUMAN: documentation link`

We'd love your feedback, edge cases, and thoughts on how your teams currently track latent temporal rot.
