import { describe, it, expect } from 'vitest';
import { ImpactSchema } from '../src/index.js';

describe('Impact Entity & Schema', () => {
  it('validates a valid impact object with lowerBound: true', () => {
    const validImpact = {
      findingId: 'find_123',
      hardReach: 5,
      degradedReach: 2,
      entryPoints: ['endpoint_api_v1_checkout'],
      paths: [
        {
          nodes: ['endpoint_api_v1_checkout', 'service_pay', 'cert_expired'],
          edges: [
            {
              from: 'endpoint_api_v1_checkout',
              to: 'service_pay',
              kind: 'requires',
              evidence: { file: 'router.ts', line: 40 },
            },
            {
              from: 'service_pay',
              to: 'cert_expired',
              kind: 'requires',
              evidence: { file: 'pay.ts', line: 12 },
            },
          ],
        },
      ],
      lowerBound: true,
    };

    const result = ImpactSchema.safeParse(validImpact);
    expect(result.success).toBe(true);
  });

  it('rejects impact when lowerBound is false or omitted (violates honesty invariant)', () => {
    const invalidImpact = {
      findingId: 'find_123',
      hardReach: 1,
      degradedReach: 0,
      entryPoints: [],
      paths: [],
      lowerBound: false,
    };

    const result = ImpactSchema.safeParse(invalidImpact);
    expect(result.success).toBe(false);

    const missingLowerBound = {
      findingId: 'find_123',
      hardReach: 1,
      degradedReach: 0,
      entryPoints: [],
      paths: [],
    };

    expect(ImpactSchema.safeParse(missingLowerBound).success).toBe(false);
  });

  it('requires at least one of findingId or nodeId', () => {
    const missingBoth = {
      hardReach: 1,
      degradedReach: 0,
      entryPoints: [],
      paths: [],
      lowerBound: true,
    };

    const result = ImpactSchema.safeParse(missingBoth);
    expect(result.success).toBe(false);
  });
});
