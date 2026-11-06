import { describe, it, expect } from 'vitest';
import { TimebombClock } from '../src/index.js';

describe('TimebombClock (Deterministic Clock Injection)', () => {
  it('uses injected ISO timestamp when provided', () => {
    const injected = '2026-11-06T12:00:00.000Z';
    const clock = new TimebombClock(injected);

    expect(clock.isSimulated()).toBe(true);
    expect(clock.nowIso()).toBe(injected);
    expect(clock.nowDate().toISOString()).toBe(injected);
    expect(clock.nowMs()).toBe(new Date(injected).getTime());
  });

  it('is deterministic: repeated nowIso() calls return identical values', () => {
    const clock = new TimebombClock('2027-01-01T00:00:00.000Z');
    const first = clock.nowIso();
    const second = clock.nowIso();
    expect(first).toBe(second);
  });

  it('supports unsimulated mode using frozen creation timestamp', () => {
    const clock = new TimebombClock();
    expect(clock.isSimulated()).toBe(false);
    expect(clock.nowIso()).toBeDefined();
    // Deterministic during the lifetime of the clock instance
    expect(clock.nowIso()).toBe(clock.nowIso());
  });
});
