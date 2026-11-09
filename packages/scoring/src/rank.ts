import { Finding, Impact, Node } from '@timebomb/schema';
import { GraphStore } from '@timebomb/graph';
import { calculateNodeCriticality } from './criticality.js';

export interface ScoreBreakdown {
  reachFactor: number;
  criticalityFactor: number;
  failureModeFactor: number;
  urgencyFactor: number;
  finalScore: number;
}

/**
 * Computes failure-mode factor based on path edge kinds and fallback guards.
 * - All-hard paths with no fallback = 1.0
 * - Any fallback-guarded or optional edge lowers the factor toward degraded (0.5).
 */
export function computeFailureModeFactor(impact: Impact, store?: GraphStore): number {
  if (impact.paths && impact.paths.length > 0) {
    let guardedCount = 0;
    for (const path of impact.paths) {
      const isGuarded = path.edges.some((e) => {
        if (e.kind === 'optional') return true;
        if (
          (e as unknown as { fallback?: string }).fallback &&
          (e as unknown as { fallback?: string }).fallback !== 'none'
        ) {
          return true;
        }
        if (store) {
          const storeEdge = store.getOutgoingEdges(e.from).find((out) => out.to === e.to);
          if (storeEdge && storeEdge.fallback !== 'none') {
            return true;
          }
        }
        return false;
      });
      if (isGuarded) {
        guardedCount++;
      }
    }
    const factor = 1.0 - 0.5 * (guardedCount / impact.paths.length);
    return Math.round(factor * 100) / 100;
  }

  // If no paths, check reach composition
  if (impact.degradedReach > 0 && impact.hardReach === 0) {
    return 0.5;
  }
  return 1.0;
}

/**
 * Computes a transparent, reproducible multi-factor score for a finding:
 * Score = Reach × Criticality × FailureMode
 *
 * NOTE: Time urgency is deliberately excluded from finalScore (DET-1 / LOWER-1 / R6).
 * Time is exposed as a separate sort axis (daysRemaining ascending) in every output.
 * Finding severity is a display label and does not enter numeric rank.
 */
export function scoreFinding(
  finding: Finding,
  impact: Impact,
  node: Node,
  store?: GraphStore,
): ScoreBreakdown {
  // 1. Reach factor: 1.0 per hard reachable node + 0.4 per degraded node (floor = 1.0)
  const reachRaw = impact.hardReach * 1.0 + impact.degradedReach * 0.4;
  const reachFactor = Math.max(1.0, reachRaw);

  // 2. Criticality factor [0.2 - 1.0] from environment and entry-point tagging
  const criticalityFactor = calculateNodeCriticality(node, {
    isEntryPoint: impact.entryPoints.includes(node.id) || node.type === 'endpoint',
    reachesEntryPoint: impact.entryPoints.length > 0,
  });

  // 3. Failure mode factor [0.5 - 1.0] from edge kinds along blast radius paths
  const failureModeFactor = computeFailureModeFactor(impact, store);

  // 4. Urgency factor: retained as diagnostic / reporting metadata, NOT in finalScore
  let urgencyFactor = 1.0;
  if (finding.daysRemaining !== null) {
    if (finding.daysRemaining <= 0) {
      urgencyFactor = 2.0; // Already detonated / overdue
    } else if (finding.daysRemaining <= 30) {
      urgencyFactor = 1.5; // Imminent (within month)
    } else if (finding.daysRemaining <= 90) {
      urgencyFactor = 1.2; // Approaching
    }
  }

  // Composite final score: Reach × Criticality × FailureMode
  const finalScore = Math.round(reachFactor * criticalityFactor * failureModeFactor * 100) / 100;

  return {
    reachFactor: Math.round(reachFactor * 100) / 100,
    criticalityFactor,
    failureModeFactor,
    urgencyFactor,
    finalScore,
  };
}
