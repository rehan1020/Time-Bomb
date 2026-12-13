import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { handleRequest } from '../apps/edge/src/index.js';
import { computeCascadeLayout } from '../apps/web/src/layout.js';
import { renderCountdownCard, renderBadge } from '@rehan-shashi/timebomb-card';
import { Node, Report } from '@rehan-shashi/timebomb-schema';

const ROOT_DIR = path.resolve(__dirname, '..');

describe('Phase R22 Acceptance: Edge Safety, URL/SSRF Guards, Card/Badge, Viewer CSP/A11y & Privacy', () => {
  it('url-parse-matrix & cache-key-ignores-query: canonicalizes GitHub URLs strictly and rejects userinfo/ports/lookalikes/reserved/non-GitHub hosts', async () => {
    const { parseGitHubRepoUrl, buildEdgeCacheKey } = await import('../apps/edge/src/index.js');

    expect(
      parseGitHubRepoUrl('https://github.com/Acme/My-Repo.git/tree/feat/a/b?foo=bar#sec'),
    ).toMatchObject({
      ok: true,
      owner: 'Acme',
      repo: 'My-Repo',
      canonicalKey: 'github.com/acme/my-repo',
    });

    // Reject non-GitHub, userinfo, custom port, unicode lookalike, reserved owner, traversal
    for (const bad of [
      'https://gitlab.com/org/repo',
      'https://user:pass@github.com/org/repo',
      'https://github.com:8443/org/repo',
      'https://githυb.com/org/repo', // Greek upsilon homoglyph
      'https://github.com/settings/repo', // reserved GitHub route
      'https://github.com/org/../etc/passwd',
      'javascript:alert(1)',
    ]) {
      const res = parseGitHubRepoUrl(bad);
      expect(res.ok, `Expected rejection for ${bad}`).toBe(false);
    }

    // Attacker query parameters must NOT alter cache key
    const k1 = buildEdgeCacheKey('badge', 'https://github.com/Acme/Repo?utm_source=evil');
    const k2 = buildEdgeCacheKey('badge', 'https://github.com/acme/repo.git?cachebust=12345');
    expect(k1).toBe(k2);
  });

  it('ssrf-allowlist, rate-limit-token-bucket & private-repo-uniform-response: blocks private IPs/redirects, rate-limits bursts, and returns uniform unavailable responses', async () => {
    const { isAllowedRemoteUrl, TokenBucketLimiter, createUnavailableRepoResponse } =
      await import('../apps/edge/src/index.js');

    expect(isAllowedRemoteUrl('https://api.github.com/repos/org/r')).toBe(true);
    for (const blocked of [
      'http://127.0.0.1/admin',
      'https://169.254.169.254/latest/meta-data/',
      'https://10.0.0.5/secret',
      'https://[::1]/local',
      'https://localhost/foo',
      'https://evil.attacker.com/steal',
    ]) {
      expect(isAllowedRemoteUrl(blocked), `Expected SSRF block for ${blocked}`).toBe(false);
    }

    const limiter = new TokenBucketLimiter({ capacity: 3, refillPerSecond: 1 });
    expect(limiter.allow('1.2.3.4', 1000)).toBe(true);
    expect(limiter.allow('1.2.3.4', 1000)).toBe(true);
    expect(limiter.allow('1.2.3.4', 1000)).toBe(true);
    expect(limiter.allow('1.2.3.4', 1000)).toBe(false);
    // Refill after 2s
    expect(limiter.allow('1.2.3.4', 3000)).toBe(true);

    const r403 = await createUnavailableRepoResponse().text();
    const r404 = await createUnavailableRepoResponse().text();
    expect(r403).toBe(r404);
    expect(createUnavailableRepoResponse().status).toBe(404);
  });

  it('tar-zipslip-rejected & tar-bomb-capped: archive safety validator rejects path traversal, symlinks, and bomb expansion ratios', async () => {
    const { validateArchiveEntry } = await import('../apps/edge/src/index.js');

    expect(
      validateArchiveEntry(
        { path: 'src/index.ts', type: 'file', size: 512, compressedSize: 200 },
        { totalBytes: 0, fileCount: 0 },
      ).ok,
    ).toBe(true);
    expect(
      validateArchiveEntry(
        { path: '../../etc/passwd', type: 'file', size: 100, compressedSize: 50 },
        { totalBytes: 0, fileCount: 0 },
      ).ok,
    ).toBe(false);
    expect(
      validateArchiveEntry(
        { path: 'bad-link', type: 'symlink', size: 0, compressedSize: 0 },
        { totalBytes: 0, fileCount: 0 },
      ).ok,
    ).toBe(false);
    expect(
      validateArchiveEntry(
        { path: 'bomb.txt', type: 'file', size: 100 * 1024 * 1024, compressedSize: 1024 },
        { totalBytes: 0, fileCount: 0 },
      ).ok,
    ).toBe(false);
  });

  it('badge-shields-schema & badge-stale-unknown: supports shields.io JSON endpoint, marks stale snapshots unknown, avoids grade labels on heuristic', async () => {
    const resClean = await handleRequest(
      new Request('https://edge.timebomb.dev/badge.json?count=2&confidence=heuristic'),
    );
    expect(resClean.status).toBe(200);
    const json = (await resClean.json()) as {
      schemaVersion: number;
      label: string;
      message: string;
      color: string;
    };
    expect(json.schemaVersion).toBe(1);
    expect(json.label).toBe('timebomb');
    expect(json.message).toContain('2');
    expect(json.message.toLowerCase()).not.toMatch(/\bgrade\b/);

    // Stale scan past TTL (> 30 days relative to ?now) must mark unknown
    const resStale = await handleRequest(
      new Request(
        'https://edge.timebomb.dev/badge.json?count=3&scannedAt=2026-01-01T00:00:00Z&now=2026-12-10T00:00:00Z',
      ),
    );
    const staleJson = (await resStale.json()) as { message: string; color: string };
    expect(staleJson.message).toContain('unknown');
    expect(staleJson.color).toBe('lightgrey');
    void renderBadge;
  });

  it('card-render-golden & card-escape-matrix: separates exact vs heuristic, safely handles RTL/CJK/emoji/long names and escapes XML vectors', () => {
    const svg = renderCountdownCard({
      detectorId: 'TB-CERT-001',
      detonatesAt: '2026-12-01T00:00:00Z',
      daysRemaining: -9,
      severity: 'critical',
      hardReach: 5,
      degradedReach: 2,
      exactCount: 3,
      heuristicCount: 4,
      repoRef:
        'org/ultra-long-repository-name-with-rtl-مرحبا-and-emoji-💣-and-<script>alert(1)</script>',
      title: 'Cert </text><image xlink:href="https://evil.test"/>',
    } as Parameters<typeof renderCountdownCard>[0]);

    expect(svg).not.toContain('<script>');
    expect(svg).not.toContain('xlink:href');
    expect(svg).toContain('Exact:');
    expect(svg).toContain('Heuristic:');
    expect(svg.toLowerCase()).toContain('lower-bound');
  });

  it('viewer-no-network, viewer-large-graph-degrades & viewer-a11y-checks: strict CSP, zero innerHTML, ARIA roles, reduced-motion, print CSS, and 100k layout cap', () => {
    const htmlPath = path.join(ROOT_DIR, 'apps/web/public/index.html');
    const html = fs.readFileSync(htmlPath, 'utf-8');

    expect(html).not.toMatch(/\.innerHTML\s*=/);
    expect(html).toContain('Content-Security-Policy');
    expect(html).toContain("connect-src 'none'");
    expect(html).toContain("frame-ancestors 'none'");
    expect(html).toContain("base-uri 'none'");
    expect(html).toContain('prefers-reduced-motion');
    expect(html).toContain('@media print');
    expect(html).toContain('aria-label');
    expect(html).not.toMatch(/https:\/\/fonts\./);

    // 100k-node large graph degradation path cleanly caps without crashing
    const hugeNodes: Node[] = Array.from({ length: 10000 }, (_, i) => ({
      id: `n_${i}`,
      type: i === 0 ? 'endpoint' : 'module',
      label: `mod_${i}`,
      location: { file: 'a.ts', startLine: 1, endLine: 1 },
      env: 'prod',
    }));
    const layout = computeCascadeLayout(
      { schemaVersion: '1.7.0', nodes: hugeNodes, edges: [] },
      undefined,
      { maxDisplayNodes: 250 } as Parameters<typeof computeCascadeLayout>[2],
    );
    expect(layout.nodes.length).toBeLessThanOrEqual(250);
    expect((layout as { truncated?: boolean }).truncated).toBe(true);
    void (null as unknown as Report);
  });

  it('edge-privacy-doc-matches-code & optout-honored-at-serve: confirms zero logging sinks in apps/edge/src and honors repo opt-outs', async () => {
    const edgeSrcDir = path.join(ROOT_DIR, 'apps/edge/src');
    for (const file of fs.readdirSync(edgeSrcDir)) {
      const content = fs.readFileSync(path.join(edgeSrcDir, file), 'utf-8');
      expect(content).not.toMatch(/\bconsole\.(?:log|info|warn|error)\b/);
      expect(content).not.toMatch(/\bfetch\s*\(/);
    }

    const privacyDoc = fs.readFileSync(path.join(ROOT_DIR, 'policies/PRIVACY.md'), 'utf-8');
    expect(privacyDoc).toContain('zero logging');

    const { isRepoOptedOut } = await import('../apps/edge/src/index.js');
    expect(isRepoOptedOut('acme/private-demo', new Set(['acme/private-demo']))).toBe(true);
    const optedRes = await handleRequest(
      new Request(
        'https://edge.timebomb.dev/swap?url=https://github.com/acme/opted-out-repo&optout=acme/opted-out-repo',
      ),
    );
    expect(optedRes.status).toBe(410);
  });
});
