import { describe, it, expect } from 'vitest';
import { Node, Finding, Impact } from '@rehan-shashi/timebomb-schema';
import { GraphStore } from '@rehan-shashi/timebomb-graph';
import { calculateNodeCriticality, scoreFinding, calculateChokepoints } from '../src/index.js';

describe('Scoring, Rank Model, and Chokepoints (WP9 Acceptance Criteria)', () => {
  const prodEndpoint: Node = {
    id: 'node_ep_prod',
    type: 'endpoint',
    label: 'POST /checkout',
    location: { file: 'router.ts', startLine: 1, endLine: 1 },
    env: 'prod',
  };

  const devFunction: Node = {
    id: 'node_fn_dev',
    type: 'function',
    label: 'debugLog',
    location: { file: 'util.ts', startLine: 1, endLine: 1 },
    env: 'dev',
  };

  it('criticality tagging: prod endpoint scores higher than dev function', () => {
    const epScore = calculateNodeCriticality(prodEndpoint);
    const fnScore = calculateNodeCriticality(devFunction);

    expect(epScore).toBe(1.0); // max type (1.0) and max env (1.0)
    expect(fnScore).toBeLessThan(epScore);
    expect(fnScore).toBeGreaterThan(0.2);
  });

  it('rank model: shows breakdown per factor and computes composite score', () => {
    const finding: Finding = {
      id: 'find_1',
      detectorId: 'TB-CERT-001',
      nodeId: prodEndpoint.id,
      detonatesAt: '2026-11-30T00:00:00Z',
      daysRemaining: 24, // <= 30 days -> urgency 1.5
      severity: 'critical', // 1.0
      confidence: 'exact',
      evidence: [{ file: 'router.ts', startLine: 1, endLine: 1 }],
      remediation: { suggestion: 'Renew' },
    };

    const impact: Impact = {
      findingId: 'find_1',
      hardReach: 5,
      degradedReach: 2,
      entryPoints: [prodEndpoint.id],
      paths: [],
      lowerBound: true,
    };

    const breakdown1 = scoreFinding(finding, impact, prodEndpoint);
    const breakdown2 = scoreFinding(finding, impact, prodEndpoint);

    // Factor breakdown
    expect(breakdown1.reachFactor).toBe(5.8); // 5*1.0 + 2*0.4
    expect(breakdown1.criticalityFactor).toBe(1.0);
    expect(breakdown1.failureModeFactor).toBe(1.0);
    expect(breakdown1.urgencyFactor).toBe(1.5);
    expect(breakdown1.finalScore).toBe(5.8); // 5.8 * 1.0 * 1.0 (urgency factor not multiplied into rank)

    // Stability across runs invariant
    expect(breakdown1).toEqual(breakdown2);
  });

  it('chokepoints: ranks SPOF nodes by downstream reach and criticality', () => {
    const store = new GraphStore();
    const cert = { ...prodEndpoint, id: 'node_cert', type: 'cert' as const, label: 'shared.crt' };
    const svc1 = { ...prodEndpoint, id: 'node_svc1', label: 'svc1' };
    const svc2 = { ...prodEndpoint, id: 'node_svc2', label: 'svc2' };

    store.addNode(cert);
    store.addNode(svc1);
    store.addNode(svc2);

    // svc1 -> cert, svc2 -> cert
    store.addEdge({
      from: 'node_svc1',
      to: 'node_cert',
      kind: 'requires',
      confidence: 'static-exact',
      evidence: { file: 'a.ts', line: 1 },
      fallback: 'none',
    });
    store.addEdge({
      from: 'node_svc2',
      to: 'node_cert',
      kind: 'requires',
      confidence: 'static-exact',
      evidence: { file: 'b.ts', line: 1 },
      fallback: 'none',
    });

    const chokepoints = calculateChokepoints(store, { topN: 5 });

    expect(chokepoints.length).toBe(1);
    expect(chokepoints[0]?.nodeId).toBe('node_cert');
    expect(chokepoints[0]?.reach).toBe(2);
    expect(chokepoints[0]?.score).toBeGreaterThan(0);
  });
});
