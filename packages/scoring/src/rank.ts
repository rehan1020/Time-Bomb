import { Finding, Impact, Node, FindingSeverity } from '@timebomb/schema';
import { calculateNodeCriticality } from './criticality.js';

const SEVERITY_WEIGHTS: Record<FindingSeverity, number> = {
  critical: 1.0,
  high: 0.75,
  medium: 0.5,
  low: 0.25,
  info: 0.1,
};

export interface ScoreBreakdown {
  reachFactor: number;
  criticalityFactor: number;
  failureModeFactor: number;
  urgencyFactor: number;
  finalScore: number;
}

/**
 * Computes a transparent, reproducible multi-factor score for a finding:
 * Score = Reach × Criticality × FailureMode (with time urgency as a separate factor)
 */
export function scoreFinding(
  finding: Finding,
  impact: Impact,
  node: Node,
): ScoreBreakdown {
  // 1. Reach factor: 1.0 per hard reachable node + 0.4 per degraded node (base + 1)
  const reachRaw = impact.hardReach * 1.0 + impact.degradedReach * 0.4;
  const reachFactor = Math.max(1.0, reachRaw);

  // 2. Criticality factor [0.2 - 1.0]
  const criticalityFactor = calculateNodeCriticality(node);

  // 3. Failure mode / severity factor [0.1 - 1.0]
  const failureModeFactor = SEVERITY_WEIGHTS[finding.severity] ?? 0.5;

  // 4. Urgency factor: time as separate multiplier axis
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

  // Composite final score
  const finalScore =
    Math.round(reachFactor * criticalityFactor * failureModeFactor * urgencyFactor * 100) / 100;

  return {
    reachFactor: Math.round(reachFactor * 100) / 100,
    criticalityFactor,
    failureModeFactor,
    urgencyFactor,
    finalScore,
  };
}
