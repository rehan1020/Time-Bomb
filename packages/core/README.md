# `@rehan-shashi/timebomb-core`

The pipeline orchestrator, injected clock, config loader, and repository file walker for **Timebomb**.

## Invariants & Guarantees

1. **Deterministic Clock**: Injected `--now` ensures all time queries across detectors and reports are completely deterministic and reproducible.
2. **Safe Walker**: Never follows symlinks outside the repository root. Skips binary files automatically using null-byte sniffing. Enforces file size (`maxFileSizeKb`) and file count (`maxFiles`) caps.
3. **Deterministic Sorting**: File traversal results are sorted lexicographically by relative path for identical outputs across runs.

## Public API

```typescript
import {
  TimebombClock,
  createClock,
  loadTimebombConfig,
  walkRepository,
  DEFAULT_TIMEBOMB_CONFIG,
} from '@rehan-shashi/timebomb-core';
```
