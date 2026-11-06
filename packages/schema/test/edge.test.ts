import { describe, it, expect } from 'vitest';
import { EdgeSchema, createEdgeId } from '../src/index.js';

describe('Edge Entity & Schema', () => {
  it('creates deterministic stable edge IDs', () => {
    const id1 = createEdgeId('node_a', 'node_b', 'requires', 'app.ts', 42);
    const id2 = createEdgeId('node_a', 'node_b', 'requires', 'app.ts', 42);
    const id3 = createEdgeId('node_a', 'node_b', 'optional', 'app.ts', 42);

    expect(id1).toBe(id2);
    expect(id1.startsWith('edge_')).toBe(true);
    expect(id1).not.toBe(id3);
  });

  it('validates a valid edge with evidence', () => {
    const validEdge = {
      from: 'node_a',
      to: 'node_b',
      kind: 'requires',
      confidence: 'static-exact',
      evidence: {
        file: 'src/index.ts',
        line: 15,
        snippetRef: 'import { auth } from "./auth.js"',
      },
      fallback: 'try-catch',
    };

    const result = EdgeSchema.safeParse(validEdge);
    expect(result.success).toBe(true);
  });

  it('rejects an edge missing evidence (violates cross-cutting evidence rule)', () => {
    const invalidEdge = {
      from: 'node_a',
      to: 'node_b',
      kind: 'requires',
      confidence: 'static-exact',
      fallback: 'none',
    };

    const result = EdgeSchema.safeParse(invalidEdge);
    expect(result.success).toBe(false);
  });

  it('rejects an invalid edge kind', () => {
    const invalidEdge = {
      from: 'node_a',
      to: 'node_b',
      kind: 'couples_with',
      confidence: 'static-exact',
      evidence: { file: 'index.ts', line: 1 },
      fallback: 'none',
    };

    const result = EdgeSchema.safeParse(invalidEdge);
    expect(result.success).toBe(false);
  });

  it('rejects an invalid fallback mechanism', () => {
    const invalidEdge = {
      from: 'node_a',
      to: 'node_b',
      kind: 'requires',
      confidence: 'static-exact',
      evidence: { file: 'index.ts', line: 1 },
      fallback: 'ignore-errors',
    };

    const result = EdgeSchema.safeParse(invalidEdge);
    expect(result.success).toBe(false);
  });
});
