import { describe, it, expect } from 'vitest';
import { computeCascadeLayout } from '../src/layout.js';
import { TimebombGraph, CURRENT_SCHEMA_VERSION } from '@rehan-shashi/timebomb-schema';

describe('@rehan-shashi/timebomb-web cascade layout engine', () => {
  it('computes concentric ring layout by hop from entrypoint', () => {
    const mockGraph: TimebombGraph = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdAt: '2026-03-01T00:00:00Z',
      nodes: [
        {
          id: 'node_ep',
          type: 'endpoint',
          label: 'POST /checkout',
          location: { file: 'routes.ts', startLine: 10, endLine: 12 },
          env: 'prod',
        },
        {
          id: 'node_svc',
          type: 'service',
          label: 'PaymentService',
          location: { file: 'service.ts', startLine: 1, endLine: 50 },
          env: 'prod',
        },
        {
          id: 'node_cert',
          type: 'cert',
          label: 'tls-cert.pem',
          location: { file: 'tls-cert.pem', startLine: 1, endLine: 20 },
          env: 'prod',
        },
      ],
      edges: [
        {
          from: 'node_ep',
          to: 'node_svc',
          kind: 'requires',
          confidence: 'static-exact',
          evidence: { file: 'routes.ts', line: 11 },
          fallback: 'none',
        },
        {
          from: 'node_svc',
          to: 'node_cert',
          kind: 'requires',
          confidence: 'static-exact',
          evidence: { file: 'service.ts', line: 25 },
          fallback: 'none',
        },
      ],
    };

    const layout = computeCascadeLayout(mockGraph);

    expect(layout.nodes).toHaveLength(3);
    expect(layout.edges).toHaveLength(2);
    expect(layout.maxHop).toBe(2);

    const epLayout = layout.nodes.find((n) => n.id === 'node_ep')!;
    const svcLayout = layout.nodes.find((n) => n.id === 'node_svc')!;
    const certLayout = layout.nodes.find((n) => n.id === 'node_cert')!;

    expect(epLayout.hop).toBe(0);
    expect(svcLayout.hop).toBe(1);
    expect(certLayout.hop).toBe(2);

    expect(layout.ringRadii).toHaveLength(3);
    expect(layout.ringRadii[0]).toBeLessThan(layout.ringRadii[1]!);
    expect(layout.ringRadii[1]!).toBeLessThan(layout.ringRadii[2]!);
  });
});
