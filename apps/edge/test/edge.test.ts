import { describe, it, expect } from 'vitest';
import { handleRequest } from '../src/index.js';

describe('@rehan-shashi/timebomb-edge handlers', () => {
  it('serves SVG badge with proper headers', async () => {
    const req = new Request('https://timebomb.dev/badge.svg?days=14&label=expires');
    const res = await handleRequest(req);

    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/svg+xml; charset=utf-8');
    expect(res.headers.get('Cache-Control')).toContain('max-age=3600');

    const body = await res.text();
    expect(body).toContain('<svg');
    expect(body).toContain('expires');
    expect(body).toContain('14 days');
  });

  it('serves countdown card with proper headers', async () => {
    const req = new Request(
      'https://timebomb.dev/card.svg?detector=TB-CERT-001&days=20&severity=critical&hardReach=8&repo=org/repo',
    );
    const res = await handleRequest(req);

    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/svg+xml; charset=utf-8');

    const body = await res.text();
    expect(body).toContain('<svg');
    expect(body).toContain('20 DAYS');
    expect(body).toContain('CRITICAL');
    expect(body).toContain('8');
    expect(body).toContain('org/repo');
  });

  it('handles URL-swap requests', async () => {
    const req = new Request('https://timebomb.dev/swap?url=https://github.com/my-org/my-project');
    const res = await handleRequest(req);

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.owner).toBe('my-org');
    expect(data.repo).toBe('my-project');
    expect(data.swapViewerUrl).toContain('my-project');
  });

  it('returns 404 for unknown route', async () => {
    const req = new Request('https://timebomb.dev/non-existent');
    const res = await handleRequest(req);
    expect(res.status).toBe(404);
  });
});
