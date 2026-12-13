import { describe, it, expect } from 'vitest';
import { Node, Edge, createNodeId } from '@rehan-shashi/timebomb-schema';
import { CURRENT_SCHEMA_VERSION } from '@rehan-shashi/timebomb-schema';
import { GraphStore, calculateImpact, findPaths } from '../src/index.js';

describe('Graph Store & Impact Propagation (WP8 Acceptance Criteria)', () => {
  const makeNode = (id: string, type: Node['type'] = 'service'): Node => ({
    id,
    type,
    label: id,
    location: { file: `${id}.ts`, startLine: 1, endLine: 10 },
    env: 'prod',
  });

  const makeEdge = (from: string, to: string, kind: Edge['kind'] = 'requires'): Edge => ({
    from,
    to,
    kind,
    confidence: 'static-exact',
    evidence: { file: `${from}.ts`, line: 5, description: `${from} calls ${to}` },
    fallback: 'none',
  });

  it('handles hard propagation: caller failure propagates to hardReach', () => {
    const store = new GraphStore();
    const endpoint = makeNode('endpoint_checkout', 'endpoint');
    const service = makeNode('service_payment');
    const cert = makeNode('cert_expired', 'cert');

    store.addNode(endpoint);
    store.addNode(service);
    store.addNode(cert);

    // endpoint -> service -> cert (both hard requires)
    store.addEdge(makeEdge('endpoint_checkout', 'service_payment', 'requires'));
    store.addEdge(makeEdge('service_payment', 'cert_expired', 'requires'));

    const impact = calculateImpact('cert_expired', store, { findingId: 'find_cert_1' });

    expect(impact.hardReach).toBe(2); // endpoint + service
    expect(impact.degradedReach).toBe(0);
    expect(impact.lowerBound).toBe(true);
    expect(impact.entryPoints).toContain('endpoint_checkout');
    expect(impact.paths.length).toBeGreaterThan(0);
    expect(impact.paths[0]?.edges[0]?.evidence).toBeDefined();
  });

  it('reach-excludes-origin: a two-node chain cert <- image gives hardReach 1, not 2', () => {
    const store = new GraphStore();
    const image = makeNode('image_web', 'image');
    const cert = makeNode('cert_ssl', 'cert');

    store.addNode(image);
    store.addNode(cert);

    // image requires cert
    store.addEdge(makeEdge('image_web', 'cert_ssl', 'requires'));

    const impact = calculateImpact('cert_ssl', store);

    // Failing origin (cert_ssl) is strictly excluded; only downstream affected nodes counted
    expect(impact.hardReach).toBe(1);
    expect(impact.degradedReach).toBe(0);
  });

  it('handles soft propagation: degraded edges propagate to degradedReach', () => {
    const store = new GraphStore();
    const caller = makeNode('caller_svc');
    const callee = makeNode('callee_svc');

    store.addNode(caller);
    store.addNode(callee);

    // caller -> callee via optional (try-catch guarded)
    store.addEdge(makeEdge('caller_svc', 'callee_svc', 'optional'));

    const impact = calculateImpact('callee_svc', store);

    expect(impact.hardReach).toBe(0);
    expect(impact.degradedReach).toBe(1); // caller_svc is degraded
    expect(impact.lowerBound).toBe(true);
  });

  it('invariants: observes edges NEVER propagate', () => {
    const store = new GraphStore();
    const observer = makeNode('telemetry_agent');
    const target = makeNode('app_core');

    store.addNode(observer);
    store.addNode(target);

    // observer -> target via "observes"
    store.addEdge(makeEdge('telemetry_agent', 'app_core', 'observes'));

    const impact = calculateImpact('app_core', store);

    expect(impact.hardReach).toBe(0);
    expect(impact.degradedReach).toBe(0);
  });

  it('cycle handling: circular dependencies terminate safely without infinite loop', () => {
    const store = new GraphStore();
    const nodeA = makeNode('node_a');
    const nodeB = makeNode('node_b');
    const nodeC = makeNode('node_c');

    store.addNode(nodeA);
    store.addNode(nodeB);
    store.addNode(nodeC);

    // A -> B -> C -> A (cycle)
    store.addEdge(makeEdge('node_a', 'node_b', 'requires'));
    store.addEdge(makeEdge('node_b', 'node_c', 'requires'));
    store.addEdge(makeEdge('node_c', 'node_a', 'requires'));

    // Calculating impact on node_c
    expect(() => calculateImpact('node_c', store)).not.toThrow();
    const impact = calculateImpact('node_c', store);

    // Visited set handles cycle cleanly: A and B reached
    expect(impact.hardReach).toBe(2);
  });

  it('findPaths extracts multi-hop paths with edge evidence', () => {
    const store = new GraphStore();
    const n1 = makeNode('n1');
    const n2 = makeNode('n2');
    const n3 = makeNode('n3');

    store.addNode(n1);
    store.addNode(n2);
    store.addNode(n3);

    store.addEdge(makeEdge('n1', 'n2', 'requires'));
    store.addEdge(makeEdge('n2', 'n3', 'requires'));

    const paths = findPaths('n1', 'n3', store, 2);
    expect(paths.length).toBe(1);
    expect(paths[0]?.nodes).toEqual(['n1', 'n2', 'n3']);
    expect(paths[0]?.edges.length).toBe(2);
  });

  it('serializes to and from TimebombGraph format', () => {
    const store = new GraphStore();
    const n = makeNode('test_node');
    store.addNode(n);
    store.addEdge(makeEdge('test_node', 'test_node', 'requires'));

    const graph = store.toGraph({ repo: 'sample' });
    expect(graph.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(graph.nodes.length).toBe(1);

    const reloaded = new GraphStore(graph);
    expect(reloaded.nodeCount()).toBe(1);
    expect(reloaded.edgeCount()).toBe(1);
  });
});
