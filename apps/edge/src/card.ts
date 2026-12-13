import { renderCountdownCard } from '@rehan-shashi/timebomb-card';
import { FindingSeverity } from '@rehan-shashi/timebomb-schema';

export function handleCard(url: URL): Response {
  const detectorId = url.searchParams.get('detector') ?? 'TB-DATE-001';
  const detonatesAt = url.searchParams.get('detonatesAt');
  const daysStr = url.searchParams.get('days');
  const daysRemaining = daysStr !== null ? parseInt(daysStr, 10) : null;
  const severity = (url.searchParams.get('severity') ?? 'medium') as FindingSeverity;
  const hardReach = parseInt(url.searchParams.get('hardReach') ?? '0', 10) || 0;
  const degradedReach = parseInt(url.searchParams.get('degradedReach') ?? '0', 10) || 0;
  const exactCount = parseInt(url.searchParams.get('exactCount') ?? '0', 10) || 0;
  const heuristicCount = parseInt(url.searchParams.get('heuristicCount') ?? '0', 10) || 0;
  const repoRef = url.searchParams.get('repo') ?? 'repository';
  const title = url.searchParams.get('title') ?? undefined;

  const svg = renderCountdownCard({
    detectorId,
    detonatesAt,
    daysRemaining,
    severity,
    hardReach,
    degradedReach,
    exactCount,
    heuristicCount,
    repoRef,
    title,
  });

  return new Response(svg, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=86400, s-maxage=86400',
    },
  });
}
