# `@rehan-shashi/timebomb-scoring`

Rank model, criticality tagging, and Single Point of Failure (SPOF) chokepoint ranking for **Timebomb**.

## Scoring Model

$$ \text{Score} = \text{Reach} \times \text{Criticality} \times \text{FailureMode} \times \text{Urgency} $$

- **Reach**: `hardReach × 1.0 + degradedReach × 0.4`
- **Criticality**: Composite of node type and environment scope (`prod` vs `dev` vs `test`)
- **FailureMode**: Severity classification (`critical`, `high`, `medium`, `low`, `info`)
- **Urgency (Time axis)**: Detonation urgency multiplier (past due = 2.0x, ≤ 30 days = 1.5x, ≤ 90 days = 1.2x)

## Public API

```typescript
import {
  calculateNodeCriticality,
  scoreFinding,
  calculateChokepoints,
  ScoreBreakdown,
} from '@rehan-shashi/timebomb-scoring';
```
