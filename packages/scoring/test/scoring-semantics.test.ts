import { describe, it, expect } from 'vitest';
import { Node, Finding, Impact, Edge, compareCodepoints } from '@rehan-shashi/timebomb-schema';
import { GraphStore } from '@rehan-shashi/timebomb-graph';
import { scoreFinding, ScoreBreakdown } from '../src/rank.js';

describe('Phase R6: Scoring Semantics Acceptance Tests', () => {
  const baseNode: Node = {
    id: 'node_service_api',
    type: 'service',
    label: 'api-service',
    location: { file: 'services/api.ts', startLine: 10, endLine: 50 },
    env: 'prod',
  };

  const baseImpact: Impact = {
    findingId: 'find_base',
    hardReach: 3,
    degradedReach: 1,
    entryPoints: ['node_service_api'],
    paths: [
      {
        nodes: ['node_service_api', 'node_target'],
        edges: [
          {
            from: 'node_service_api',
            to: 'node_target',
            kind: 'requires',
            evidence: { file: 'services/api.ts', line: 20 },
          },
        ],
      },
    ],
    lowerBound: true,
  };

  it('rank-no-double-count: two findings identical except daysRemaining have equal rank but different time order', () => {
    // Two findings against the same node and impact, but with different daysRemaining and severities
    // Severity is a display label derived from daysRemaining; neither time nor severity must enter numeric rank.
    const findingA: Finding = {
      id: 'find_imminent',
      detectorId: 'TB-CERT-001',
      nodeId: baseNode.id,
      detonatesAt: '2026-11-20T00:00:00.000Z',
      daysRemaining: 10, // Imminent: within 30 days
      severity: 'critical',
      confidence: 'exact',
      evidence: [{ file: 'services/api.ts', startLine: 15, endLine: 16 }],
      remediation: { suggestion: 'Rotate certificate immediately' },
    };

    const findingB: Finding = {
      id: 'find_future',
      detectorId: 'TB-CERT-001',
      nodeId: baseNode.id,
      detonatesAt: '2027-06-01T00:00:00.000Z',
      daysRemaining: 200, // Distant: > 90 days
      severity: 'low',
      confidence: 'exact',
      evidence: [{ file: 'services/api.ts', startLine: 15, endLine: 16 }],
      remediation: { suggestion: 'Plan certificate rotation' },
    };

    const scoreA: ScoreBreakdown = scoreFinding(findingA, baseImpact, baseNode);
    const scoreB: ScoreBreakdown = scoreFinding(findingB, baseImpact, baseNode);

    // 1. Equal rank score (no double count of daysRemaining or severity in numeric rank)
    expect(scoreA.finalScore).toBe(scoreB.finalScore);

    // 2. Different time ordering: findingA detonates sooner than findingB
    const findings = [findingB, findingA];
    const orderedByTime = [...findings].sort((a, b) => {
      const aTime = a.daysRemaining ?? Number.MAX_SAFE_INTEGER;
      const bTime = b.daysRemaining ?? Number.MAX_SAFE_INTEGER;
      return aTime - bTime;
    });

    expect(orderedByTime[0]?.id).toBe('find_imminent');
    expect(orderedByTime[1]?.id).toBe('find_future');
  });

  it('rank-failure-mode: a guarded-path finding ranks below an unguarded one with the same reach', () => {
    const storeUnguarded = new GraphStore();
    const storeGuarded = new GraphStore();

    const nodeA: Node = { ...baseNode, id: 'node_target_unguarded' };
    const nodeB: Node = { ...baseNode, id: 'node_target_guarded' };

    storeUnguarded.addNode(baseNode);
    storeUnguarded.addNode(nodeA);
    const edgeUnguarded: Edge = {
      from: baseNode.id,
      to: nodeA.id,
      kind: 'requires',
      confidence: 'static-exact',
      evidence: { file: 'services/api.ts', line: 20 },
      fallback: 'none', // Unguarded, hard failure
    };
    storeUnguarded.addEdge(edgeUnguarded);

    storeGuarded.addNode(baseNode);
    storeGuarded.addNode(nodeB);
    const edgeGuarded: Edge = {
      from: baseNode.id,
      to: nodeB.id,
      kind: 'requires',
      confidence: 'static-exact',
      evidence: { file: 'services/api.ts', line: 20 },
      fallback: 'try-catch', // Guarded path
    };
    storeGuarded.addEdge(edgeGuarded);

    const impactUnguarded: Impact = {
      findingId: 'find_unguarded',
      hardReach: 2,
      degradedReach: 0,
      entryPoints: [baseNode.id],
      paths: [
        {
          nodes: [baseNode.id, nodeA.id],
          edges: [
            {
              from: baseNode.id,
              to: nodeA.id,
              kind: 'requires',
              evidence: { file: 'services/api.ts', line: 20 },
            },
          ],
        },
      ],
      lowerBound: true,
    };

    const impactGuarded: Impact = {
      findingId: 'find_guarded',
      hardReach: 2,
      degradedReach: 0,
      entryPoints: [baseNode.id],
      paths: [
        {
          nodes: [baseNode.id, nodeB.id],
          edges: [
            {
              from: baseNode.id,
              to: nodeB.id,
              kind: 'requires',
              evidence: { file: 'services/api.ts', line: 20 },
            },
          ],
        },
      ],
      lowerBound: true,
    };

    const findingUnguarded: Finding = {
      id: 'find_unguarded',
      detectorId: 'TB-CERT-001',
      nodeId: nodeA.id,
      detonatesAt: '2026-11-20T00:00:00.000Z',
      daysRemaining: 15,
      severity: 'critical',
      confidence: 'exact',
      evidence: [{ file: 'services/api.ts', startLine: 15, endLine: 16 }],
      remediation: { suggestion: 'Rotate certificate' },
    };

    const findingGuarded: Finding = {
      id: 'find_guarded',
      detectorId: 'TB-CERT-001',
      nodeId: nodeB.id,
      detonatesAt: '2026-11-20T00:00:00.000Z',
      daysRemaining: 15,
      severity: 'critical',
      confidence: 'exact',
      evidence: [{ file: 'services/api.ts', startLine: 15, endLine: 16 }],
      remediation: { suggestion: 'Rotate certificate' },
    };

    const scoreUnguarded = scoreFinding(findingUnguarded, impactUnguarded, nodeA, storeUnguarded);
    const scoreGuarded = scoreFinding(findingGuarded, impactGuarded, nodeB, storeGuarded);

    // Guarded-path finding must rank strictly below unguarded finding with same reach
    expect(scoreGuarded.finalScore).toBeLessThan(scoreUnguarded.finalScore);
    expect(scoreUnguarded.failureModeFactor).toBe(1.0);
    expect(scoreGuarded.failureModeFactor).toBeLessThan(1.0);
  });

  it('rank-stability: repeated runs produce identical order including ties', () => {
    const finding1: Finding = {
      id: 'find_alpha',
      detectorId: 'TB-TODO-001',
      nodeId: 'node_1',
      detonatesAt: '2026-12-01T00:00:00.000Z',
      daysRemaining: 30,
      severity: 'medium',
      confidence: 'heuristic',
      evidence: [{ file: 'a.ts', startLine: 5, endLine: 5 }],
      remediation: { suggestion: 'Address TODO' },
    };

    const finding2: Finding = {
      id: 'find_beta',
      detectorId: 'TB-TODO-001',
      nodeId: 'node_2',
      detonatesAt: '2026-12-01T00:00:00.000Z',
      daysRemaining: 30,
      severity: 'medium',
      confidence: 'heuristic',
      evidence: [{ file: 'b.ts', startLine: 5, endLine: 5 }],
      remediation: { suggestion: 'Address TODO' },
    };

    const score1 = scoreFinding(finding1, baseImpact, baseNode);
    const score2 = scoreFinding(finding2, baseImpact, baseNode);

    // Compute order deterministically
    const sortFindings = (list: Finding[], scores: Map<string, number>) => {
      return [...list].sort((a, b) => {
        const diff = (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0);
        if (diff !== 0) return diff;
        const timeDiff = (a.daysRemaining ?? 99999) - (b.daysRemaining ?? 99999);
        if (timeDiff !== 0) return timeDiff;
        return compareCodepoints(a.id, b.id);
      });
    };

    const scoreMap = new Map([
      [finding1.id, score1.finalScore],
      [finding2.id, score2.finalScore],
    ]);

    const orderRun1 = sortFindings([finding1, finding2], scoreMap).map((f) => f.id);
    const orderRun2 = sortFindings([finding2, finding1], scoreMap).map((f) => f.id);
    const orderRun3 = sortFindings([finding1, finding2], scoreMap).map((f) => f.id);

    expect(orderRun1).toEqual(orderRun2);
    expect(orderRun2).toEqual(orderRun3);
    expect(orderRun1).toEqual(['find_alpha', 'find_beta']);
  });
});
