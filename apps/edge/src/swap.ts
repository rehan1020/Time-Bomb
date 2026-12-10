import { stableStringify } from '@timebomb/schema';

export function handleUrlSwap(url: URL): Response {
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

  // Sanitize target URL
  let parsedTarget: URL;
  try {
    parsedTarget = new URL(targetUrl);
  } catch {
    return new Response(stableStringify({ error: 'Invalid URL provided' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  // Extract repo owner & name if GitHub
  const parts = parsedTarget.pathname.replace(/^\/|\/$/g, '').split('/');
  const owner = parts[0] ?? '';
  const repo = parts[1] ?? '';

  return new Response(
    stableStringify({
      targetUrl,
      owner,
      repo,
      swapViewerUrl: `/viewer?repo=${encodeURIComponent(targetUrl)}`,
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
