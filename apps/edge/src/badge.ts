import { renderBadge } from '@timebomb/card';

export function handleBadge(url: URL): Response {
  const daysStr = url.searchParams.get('days');
  const countStr = url.searchParams.get('count');
  const label = url.searchParams.get('label') ?? 'timebomb';
  const customColor = url.searchParams.get('color');

  let message = 'clean';
  let color = 'green';

  if (daysStr !== null) {
    const days = parseInt(daysStr, 10);
    if (!isNaN(days)) {
      if (days <= 0) {
        message = 'detonated';
        color = 'red';
      } else if (days <= 30) {
        message = `${days} days`;
        color = 'red';
      } else if (days <= 90) {
        message = `${days} days`;
        color = 'orange';
      } else {
        message = `${days} days`;
        color = 'blue';
      }
    }
  } else if (countStr !== null) {
    const count = parseInt(countStr, 10);
    if (!isNaN(count)) {
      message = count === 1 ? '1 bomb' : `${count} bombs`;
      color = count > 0 ? 'red' : 'green';
    }
  }

  const svg = renderBadge({
    label,
    message,
    color: customColor ?? color,
  });

  return new Response(svg, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=3600',
    },
  });
}
