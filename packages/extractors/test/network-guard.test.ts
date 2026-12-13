import { describe, it, expect } from 'vitest';
import http from 'node:http';
import net from 'node:net';
import dns from 'node:dns';
import child_process from 'node:child_process';

describe('NetworkGuard active (@rehan-shashi/timebomb-extractors)', () => {
  it('throws on fetch attempts in test runs', () => {
    expect(() => globalThis.fetch('https://example.com')).toThrowError(/Disallowed network call/);
  });

  it('throws on http.request attempts in test runs', () => {
    expect(() => http.request('http://example.com')).toThrowError(/Disallowed network call/);
  });

  it('throws on net.connect attempts in test runs', () => {
    expect(() => net.connect(8080, '127.0.0.1')).toThrowError(/Disallowed network call/);
  });

  it('throws on dns.lookup attempts in test runs', () => {
    expect(() => dns.lookup('example.com', () => {})).toThrowError(/Disallowed network call/);
  });

  it('throws on child_process.spawn attempts in test runs', () => {
    expect(() => child_process.spawn('echo', ['hello'])).toThrowError(/Disallowed network call/);
  });
});
