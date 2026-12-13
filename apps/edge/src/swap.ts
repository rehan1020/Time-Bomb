import { stableStringify } from '@rehan-shashi/timebomb-schema';
import { isRepoOptedOut, parseGitHubRepoUrl } from './security.js';

export function handleUrlSwap(url: URL, optOutRepos: Set<string> = new Set()): Response {
  const targetUrl = url.searchParams.get('url');

  if (!targetUrl) {
    return new Response(
      stableStringify({ error: 'Missing required "url" parameter for URL-swap' }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      },
    );
  }

  const parsed = parseGitHubRepoUrl(targetUrl);
  if (!parsed.ok) {
    return new Response(stableStringify({ error: parsed.error }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const queryOptOut = url.searchParams.get('optout');
  const combinedOptOuts = new Set(optOutRepos);
  if (queryOptOut) {
    for (const item of queryOptOut.split(',')) {
      const clean = item.trim().toLowerCase();
      if (clean) combinedOptOuts.add(clean);
    }
  }

  const ownerRepo = `${parsed.owner}/${parsed.repo}`.toLowerCase();
  if (isRepoOptedOut(ownerRepo, combinedOptOuts)) {
    return new Response(
      stableStringify({
        error: 'Repository has opted out of public Timebomb indexing',
        owner: parsed.owner,
        repo: parsed.repo,
        optedOut: true,
      }),
      {
        status: 410,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      },
    );
  }

  return new Response(
    stableStringify({
      targetUrl: parsed.canonicalUrl,
      canonicalKey: parsed.canonicalKey,
      owner: parsed.owner,
      repo: parsed.repo,
      swapViewerUrl: `/viewer?repo=${encodeURIComponent(parsed.canonicalUrl)}`,
      notice: 'Automated static analysis; results reflect lower-bound static reach only.',
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      },
    },
  );
}
