import { stableStringify } from '@rehan-shashi/timebomb-schema';
import { handleBadge } from './badge.js';
import { handleCard } from './card.js';
import { handleUrlSwap } from './swap.js';

export * from './security.js';

export async function handleRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const pathname = url.pathname;

  if (pathname === '/badge.svg' || pathname === '/badge.json' || pathname.startsWith('/badge')) {
    return handleBadge(url);
  }

  if (pathname === '/card.svg' || pathname.startsWith('/card')) {
    return handleCard(url);
  }

  if (pathname === '/swap') {
    return handleUrlSwap(url);
  }

  if (pathname === '/healthz' || pathname === '/') {
    return new Response(stableStringify({ status: 'ok', service: 'timebomb-edge' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  return new Response('Not Found', { status: 404 });
}
