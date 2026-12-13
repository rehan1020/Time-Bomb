# `@rehan-shashi/timebomb-graph`

In-memory typed dependency graph store, reach propagation, and blast-radius calculator for **Timebomb**.

## Core Invariants

1. **Honest Lower Bound**: Blast radius is strictly reported as a lower bound (`lowerBound: true`).
2. **Hard vs Degraded Reach**: Hard reach (`requires`) and degraded reach (`optional`) are separated.
3. **Observes Never Propagates**: Edges of kind `observes` are non-blocking and never propagate failure.
4. **Cycle Safety**: Circular dependencies are handled cleanly via visited sets without infinite loops.

## Public API

```typescript
import {
  GraphStore,
  calculateImpact,
  findPaths,
  reverseTraverse,
} from '@rehan-shashi/timebomb-graph';
```
