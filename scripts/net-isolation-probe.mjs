#!/usr/bin/env node
/**
 * scripts/net-isolation-probe.mjs
 *
 * Verifies that network isolation is genuinely active.
 * Attempts 3 external network calls:
 * 1. DNS lookup of example.com
 * 2. Raw TCP connection to 1.1.1.1:443 (timeout 3000ms)
 * 3. HTTP fetch to https://example.com
 *
 * Exits 0 ONLY if ALL 3 calls FAIL (network is confirmed denied).
 * Exits 1 if ANY call succeeds (network leak detected!).
 */
import dns from 'node:dns';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export async function probeDns(hostname = 'example.com') {
  return new Promise((resolve) => {
    dns.lookup(hostname, (err, address) => {
      if (err) {
        resolve({ success: false, error: err.message });
      } else {
        resolve({ success: true, address });
      }
    });
  });
}

export async function probeTcp(host = '1.1.1.1', port = 443, timeoutMs = 3000) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        socket.destroy();
        resolve({ success: false, error: `Connection timed out after ${timeoutMs}ms` });
      }
    }, timeoutMs);

    socket.connect(port, host, () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        socket.destroy();
        resolve({ success: true });
      }
    });

    socket.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        socket.destroy();
        resolve({ success: false, error: err.message });
      }
    });
  });
}

export async function probeFetch(url = 'https://example.com', timeoutMs = 3000) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    return { success: true, status: res.status };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

export function evaluateProbeResults(results) {
  const leaks = [];
  if (results.dns?.success) {
    leaks.push(`DNS resolved: ${JSON.stringify(results.dns.address)}`);
  }
  if (results.tcp?.success) {
    leaks.push('TCP connection succeeded to 1.1.1.1:443');
  }
  if (results.fetch?.success) {
    leaks.push(`fetch succeeded with HTTP status ${results.fetch.status}`);
  }

  return {
    isolated: leaks.length === 0,
    leaks,
  };
}

export async function runProbe() {
  console.log('[net-isolation-probe] Probing for network connectivity...');

  const [dnsRes, tcpRes, fetchRes] = await Promise.all([probeDns(), probeTcp(), probeFetch()]);

  const evaluation = evaluateProbeResults({
    dns: dnsRes,
    tcp: tcpRes,
    fetch: fetchRes,
  });

  if (!evaluation.isolated) {
    console.error(
      `[net-isolation-probe] FAILED: Network is accessible! Leaks detected:\n  - ${evaluation.leaks.join('\n  - ')}`,
    );
    return false;
  }

  console.log('[net-isolation-probe] SUCCESS: All network calls failed. Isolation is verified.');
  console.log(`  - DNS error: ${dnsRes.error}`);
  console.log(`  - TCP error: ${tcpRes.error}`);
  console.log(`  - fetch error: ${fetchRes.error}`);
  return true;
}

const isDirectEntry =
  process.argv[1] && path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);

if (isDirectEntry) {
  runProbe().then((isolated) => {
    process.exitCode = isolated ? 0 : 1;
  });
}
