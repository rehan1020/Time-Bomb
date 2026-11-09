/**
 * Test Network Guard: Enforces zero network calls in tests.
 * Patches global fetch, http, https, net, dns, and child_process APIs to throw immediately.
 */
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import dns from 'node:dns';
import child_process from 'node:child_process';

export function installNetworkGuard(): void {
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
  net.Socket.prototype.connect = disallowed(
    'net.Socket.prototype.connect',
  ) as unknown as typeof net.Socket.prototype.connect;

  // Patch dns
  dns.lookup = disallowed('dns.lookup') as unknown as typeof dns.lookup;
  dns.resolve = disallowed('dns.resolve') as unknown as typeof dns.resolve;

  // Patch child_process
  child_process.exec = disallowed('child_process.exec') as unknown as typeof child_process.exec;
  child_process.execSync = disallowed(
    'child_process.execSync',
  ) as unknown as typeof child_process.execSync;
  child_process.spawn = disallowed('child_process.spawn') as unknown as typeof child_process.spawn;
  child_process.spawnSync = disallowed(
    'child_process.spawnSync',
  ) as unknown as typeof child_process.spawnSync;
}

// Automatically install if loaded as setup file
installNetworkGuard();
