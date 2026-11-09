import { describe, it, expect } from 'vitest';
import http from 'node:http';
import net from 'node:net';
import child_process from 'node:child_process';

describe('NetworkGuard active (@timebomb/schema)', () => {
  it('throws on fetch attempts in test runs', async () => {
    expect(() => globalThis.fetch('https://example.com')).toThrowError(/Disallowed network call/);
  });

  it('throws on http.get attempts in test runs', () => {
    expect(() => http.get('http://example.com')).toThrowError(/Disallowed network call/);
  });

  it('net.connect throws immediately under NetworkGuard', () => {
    expect(() => net.connect(8080, '127.0.0.1')).toThrowError(/Disallowed network call/);
  });

  it('child_process.spawn throws immediately under NetworkGuard', () => {
    expect(() => child_process.spawn('echo', ['hello'])).toThrowError(/Disallowed network call/);
  });
});
