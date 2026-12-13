import { Chokepoint, compareCodepoints } from '@rehan-shashi/timebomb-schema';
import {
  GraphStore,
  computeReverseDominators,
  reverseTraverse,
} from '@rehan-shashi/timebomb-graph';
import { calculateNodeCriticalityHundredths } from './criticality.js';

export interface ChokepointOptions {
  topN?: number;
}

/**
 * Calculates Single Points of Failure (SPOFs) using reverse-graph dominator analysis
 * combined with downstream reach and integer criticality arithmetic (DET-3).
 * Skips zero-in-degree nodes in O(1) so 50k+ fan-in hub graphs scale linearly.
 */
export function calculateChokepoints(store: GraphStore, options?: ChokepointOptions): Chokepoint[] {
  const nodes = store.getAllNodes();
  const dominators = computeReverseDominators(store);
  const hasAnyEntryPoints = nodes.some(
    (n) => n.type === 'endpoint' || n.type === 'cron' || n.type === 'workflow',
  );

  interface RankedPoint {
    chokepoint: Chokepoint;
    domHard: number;
    domAll: number;
  }

  const scoredPoints: RankedPoint[] = [];

  for (const node of nodes) {
    const incoming = store.getIncomingEdges(node.id);
    if (!incoming.some((e) => e.kind !== 'observes')) {
      continue;
    }

    const rev = reverseTraverse(node.id, store);
    const totalReach = rev.hardNodes.size + rev.degradedNodes.size;
    if (totalReach === 0) continue;

    const domHard = dominators.dominatedHard.get(node.id) ?? 0;
    const domAll = dominators.dominatedAll.get(node.id) ?? 0;

    // When explicit entrypoints exist, exclude non-dominator redundant diamond branches
    // (nodes that disconnect zero entrypoints on any leaf-to-entrypoint path).
    if (hasAnyEntryPoints && domHard === 0 && domAll === 0) {
      continue;
    }

    const criticalityHundredths = calculateNodeCriticalityHundredths(node);
    const scoreHundredths = totalReach * criticalityHundredths;

    scoredPoints.push({
      chokepoint: {
        nodeId: node.id,
        reach: totalReach,
        label: node.label,
        score: scoreHundredths / 100,
      },
      domHard,
      domAll,
    });
  }

  // Sort strictly by:
  // 1. Hard SPOF dominator presence (hard-dominating bottlenecks outrank optional-only hubs)
  // 2. Score desc (exact reach * criticality)
  // 3. Dominated count desc
  // 4. Reach desc
  // 5. Codepoint nodeId asc
  scoredPoints.sort((a, b) => {
    const aHard = a.domHard > 0 ? 1 : 0;
    const bHard = b.domHard > 0 ? 1 : 0;
    if (bHard !== aHard) return bHard - aHard;
    if (b.chokepoint.score !== a.chokepoint.score) {
      return b.chokepoint.score - a.chokepoint.score;
    }
    if (b.domHard !== a.domHard) return b.domHard - a.domHard;
    if (b.chokepoint.reach !== a.chokepoint.reach) {
      return b.chokepoint.reach - a.chokepoint.reach;
    }
    return compareCodepoints(a.chokepoint.nodeId, b.chokepoint.nodeId);
  });

  const topN = options?.topN ?? 10;
  return scoredPoints.slice(0, topN).map((r) => r.chokepoint);
}
