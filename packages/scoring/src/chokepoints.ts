import { Chokepoint, compareCodepoints } from '@timebomb/schema';
import { GraphStore, calculateImpact } from '@timebomb/graph';
import { calculateNodeCriticalityHundredths } from './criticality.js';

export interface ChokepointOptions {
  topN?: number;
}

/**
 * Calculates Single Points of Failure (SPOFs) ranked by downstream reach.
 * Ranks are stable across runs (deterministic sorting by score, reach, nodeId)
 * and computed via exact integer arithmetic (DET-3).
 */
export function calculateChokepoints(store: GraphStore, options?: ChokepointOptions): Chokepoint[] {
  const nodes = store.getAllNodes();
  const scoredPoints: Chokepoint[] = [];

  for (const node of nodes) {
    const impact = calculateImpact(node.id, store);
    const totalReach = impact.hardReach + impact.degradedReach;

    // Only nodes that actually have downstream impact count as chokepoints
    if (totalReach > 0) {
      const criticalityHundredths = calculateNodeCriticalityHundredths(node);
      const scoreHundredths = totalReach * criticalityHundredths;

      scoredPoints.push({
        nodeId: node.id,
        reach: totalReach,
        label: node.label,
        score: scoreHundredths / 100,
      });
    }
  }

  // Sort descending by score, tiebreak by reach desc, tiebreak by nodeId asc
  scoredPoints.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    if (b.reach !== a.reach) {
      return b.reach - a.reach;
    }
    return compareCodepoints(a.nodeId, b.nodeId);
  });

  const topN = options?.topN ?? 10;
  return scoredPoints.slice(0, topN);
}
