import { describe, it, expect } from 'vitest';
import {
  validateNode,
  validateEdge,
  validateFinding,
  validateImpact,
  validateReport,
  validateGraph,
  assertValidNode,
  SchemaValidationError,
} from '../src/index.js';

describe('Validators Engine & Typed Errors', () => {
  it('validateNode returns typed error list on failure', () => {
    const badNode = { id: 123, type: 'invalid' };
    const res = validateNode(badNode);

    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.errors.length).toBeGreaterThan(0);
      expect(res.errors[0]).toHaveProperty('path');
      expect(res.errors[0]).toHaveProperty('message');
    }
  });

  it('assertValidNode throws SchemaValidationError on failure', () => {
    const badNode = { id: 'x', type: 'bad_type' };

    expect(() => assertValidNode(badNode)).toThrowError(SchemaValidationError);
  });

  it('validateEdge rejects edge without evidence', () => {
    const res = validateEdge({
      from: 'a',
      to: 'b',
      kind: 'requires',
      confidence: 'declared',
      fallback: 'none',
    });
    expect(res.success).toBe(false);
  });
});
