import { Finding, Impact, Node } from '@rehan-shashi/timebomb-schema';
import { GraphStore } from '@rehan-shashi/timebomb-graph';
import { calculateNodeCriticalityHundredths } from './criticality.js';

export interface ScoreBreakdown {
  reachFactor: number;
  criticalityFactor: number;
  failureModeFactor: number;
  urgencyFactor: number;
  finalScore: number;
  /** Exact fixed-point integer representation (hundredths = value * 100) for tie-free ranking */
  finalScoreHundredths?: number;
}

/**
 * Computes failure-mode factor in integer hundredths [50..100]:
 * - All-hard paths with no fallback = 100 (1.00)
 * - Any fallback-guarded or optional edge lowers the factor toward degraded = 50 (0.50).
 */
export function computeFailureModeHundredths(impact: Impact, store?: GraphStore): number {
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
    const total = impact.paths.length;
    // Exact integer half-up rounding of (100 - 50 * guardedCount / total)
    const num = (total * 100 - guardedCount * 50) * 2 + total;
    return Math.trunc(num / (2 * total));
  }

  // If no paths, check reach composition
  if (impact.degradedReach > 0 && impact.hardReach === 0) {
    return 50;
  }
  return 100;
}

/**
 * Computes failure-mode factor [0.5 - 1.0] from integer hundredths.
 */
export function computeFailureModeFactor(impact: Impact, store?: GraphStore): number {
  return computeFailureModeHundredths(impact, store) / 100;
}

/**
 * Computes a transparent, reproducible multi-factor score for a finding using
 * pure fixed-point integer arithmetic (DET-3):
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
  // 1. Reach factor in integer hundredths: 100 per hard reachable node + 40 per degraded node (floor = 100)
  const hardCount = Math.max(0, Math.trunc(impact.hardReach));
  const degCount = Math.max(0, Math.trunc(impact.degradedReach));
  const reachRawHundredths = hardCount * 100 + degCount * 40;
  const reachHundredths = Math.max(100, reachRawHundredths);

  // 2. Criticality factor in integer hundredths [20..100]
  const criticalityHundredths = calculateNodeCriticalityHundredths(node, {
    isEntryPoint: impact.entryPoints.includes(node.id) || node.type === 'endpoint',
    reachesEntryPoint: impact.entryPoints.length > 0,
  });

  // 3. Failure mode factor in integer hundredths [50..100]
  const failureModeHundredths = computeFailureModeHundredths(impact, store);

  // 4. Urgency factor: retained as diagnostic / reporting metadata, NOT in finalScore
  let urgencyHundredths = 100;
  if (finding.daysRemaining !== null) {
    if (finding.daysRemaining <= 0) {
      urgencyHundredths = 200; // Already detonated / overdue
    } else if (finding.daysRemaining <= 30) {
      urgencyHundredths = 150; // Imminent (within month)
    } else if (finding.daysRemaining <= 90) {
      urgencyHundredths = 120; // Approaching
    }
  }

  // Composite final score using exact BigInt multiplication + integer half-up rounding to hundredths
  const product =
    BigInt(reachHundredths) * BigInt(criticalityHundredths) * BigInt(failureModeHundredths);
  const finalScoreHundredths = Number((product + 5000n) / 10000n);

  return {
    reachFactor: reachHundredths / 100,
    criticalityFactor: criticalityHundredths / 100,
    failureModeFactor: failureModeHundredths / 100,
    urgencyFactor: urgencyHundredths / 100,
    finalScore: finalScoreHundredths / 100,
    finalScoreHundredths,
  };
}
