import { renderBadge } from '@rehan-shashi/timebomb-card';
import { stableStringify } from '@rehan-shashi/timebomb-schema';

const STALE_TTL_MS = 30 * 86_400_000;

export function handleBadge(url: URL): Response {
  const daysStr = url.searchParams.get('days');
  const countStr = url.searchParams.get('count');
  const confidence = url.searchParams.get('confidence') ?? 'exact';
  const label = url.searchParams.get('label') ?? 'timebomb';
  const customColor = url.searchParams.get('color');
  const scannedAtStr = url.searchParams.get('scannedAt');
  const nowStr = url.searchParams.get('now');
  const isJsonFormat = url.pathname.endsWith('.json') || url.searchParams.get('format') === 'json';

  let message = confidence === 'heuristic' ? 'clean (lower bound)' : 'clean';
  let color = 'green';
  let shieldsColor = 'brightgreen';

  // Mark stale snapshots as unknown beyond TTL cleanly
  if (scannedAtStr && nowStr) {
    const scannedMs = Date.parse(scannedAtStr);
    const nowMs = Date.parse(nowStr);
    if (Number.isFinite(scannedMs) && Number.isFinite(nowMs) && nowMs - scannedMs > STALE_TTL_MS) {
      message = 'unknown (stale)';
      color = 'gray';
      shieldsColor = 'lightgrey';
      return respondBadge(isJsonFormat, label, message, customColor ?? color, shieldsColor);
    }
  }

  if (daysStr !== null) {
    const days = parseInt(daysStr, 10);
    if (!isNaN(days)) {
      if (days <= 0) {
        message = 'detonated';
        color = 'red';
        shieldsColor = 'red';
      } else if (days <= 30) {
        message = `${days} days`;
        color = 'red';
        shieldsColor = 'red';
      } else if (days <= 90) {
        message = `${days} days`;
        color = 'orange';
        shieldsColor = 'orange';
      } else {
        message = `${days} days`;
        color = 'blue';
        shieldsColor = 'blue';
      }
    }
  } else if (countStr !== null) {
    const count = parseInt(countStr, 10);
    if (!isNaN(count)) {
      const noun = count === 1 ? 'hazard' : 'hazards';
      message = confidence === 'heuristic' ? `${count} ${noun} (heuristic)` : `${count} ${noun}`;
      color = count > 0 ? 'red' : 'green';
      shieldsColor = count > 0 ? 'red' : 'brightgreen';
    }
  }

  return respondBadge(isJsonFormat, label, message, customColor ?? color, shieldsColor);
}

function respondBadge(
  isJson: boolean,
  label: string,
  message: string,
  svgColor: string,
  shieldsColor: string,
): Response {
  if (isJson) {
    return new Response(
      stableStringify({
        schemaVersion: 1,
        label,
        message,
        color: shieldsColor,
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=3600, s-maxage=3600',
        },
      },
    );
  }

  const svg = renderBadge({
    label,
    message,
    color: svgColor,
  });

  return new Response(svg, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=3600',
    },
  });
}
