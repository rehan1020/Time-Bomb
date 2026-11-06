/**
 * Test Network Guard: Enforces zero network calls in tests.
 * Patches global fetch, http, https, net, and dns APIs to throw immediately.
 */
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import dns from 'node:dns';

export function installNetworkGuard(): void {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    throw new Error(`[NetworkGuard] Disallowed network call in test: fetch("${url}")`);
  };

  const disallowed = (apiName: string) => {
    return () => {
      throw new Error(`[NetworkGuard] Disallowed network call in test: ${apiName}`);
    };
  };

  // Patch http and https
  http.request = disallowed('http.request') as unknown as typeof http.request;
  http.get = disallowed('http.get') as unknown as typeof http.get;
  https.request = disallowed('https.request') as unknown as typeof https.request;
  https.get = disallowed('https.get') as unknown as typeof https.get;

  // Patch net
  net.connect = disallowed('net.connect') as unknown as typeof net.connect;
  net.createConnection = disallowed(
    'net.createConnection',
  ) as unknown as typeof net.createConnection;

  // Patch dns
  dns.lookup = disallowed('dns.lookup') as unknown as typeof dns.lookup;
  dns.resolve = disallowed('dns.resolve') as unknown as typeof dns.resolve;
}

// Automatically install if loaded as setup file
installNetworkGuard();
