import { describe, it, expect } from 'vitest';
import net from 'node:net';
import child_process from 'node:child_process';

describe('NetworkGuard active (@timebomb/extractors)', () => {
  it('net.connect throws immediately under NetworkGuard', () => {
    expect(() => net.connect(8080, '127.0.0.1')).toThrowError(/Disallowed network call/);
  });

  it('child_process.spawn throws immediately under NetworkGuard', () => {
    expect(() => child_process.spawn('echo', ['hello'])).toThrowError(/Disallowed network call/);
  });
});
