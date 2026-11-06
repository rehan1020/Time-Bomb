import { describe, it, expect } from 'vitest';
import http from 'node:http';

describe('Network Guard', () => {
  it('throws on fetch attempts in test runs', async () => {
    expect(() => globalThis.fetch('https://example.com')).toThrowError(/Disallowed network call/);
  });

  it('throws on http.get attempts in test runs', () => {
    expect(() => http.get('http://example.com')).toThrowError(/Disallowed network call/);
  });
});
