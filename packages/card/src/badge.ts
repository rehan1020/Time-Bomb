import { escapeXmlSafe } from '@rehan-shashi/timebomb-redact';

export interface BadgeOptions {
  label?: string;
  message: string;
  color?: string;
}

const COLOR_MAP: Record<string, string> = {
  red: '#e11d48',
  orange: '#f97316',
  yellow: '#eab308',
  green: '#10b981',
  blue: '#3b82f6',
  purple: '#8b5cf6',
  gray: '#64748b',
};

export function renderBadge(options: BadgeOptions): string {
  const rawLabel = options.label ?? 'timebomb';
  const rawMessage = options.message;
  const rawColor = options.color ?? 'blue';
  const isSafeHex = /^#[0-9a-fA-F]{3,6}$/.test(rawColor);
  const bgRight = COLOR_MAP[rawColor] ?? (isSafeHex ? rawColor : '#3b82f6');
  const bgLeft = '#1e293b';

  const label = escapeXmlSafe(rawLabel);
  const message = escapeXmlSafe(rawMessage);

  const labelWidth = Math.max(40, rawLabel.length * 7 + 12);
  const msgWidth = Math.max(40, rawMessage.length * 7 + 14);
  const totalWidth = labelWidth + msgWidth;
  const height = 20;

  const labelX = labelWidth / 2;
  const msgX = labelWidth + msgWidth / 2;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="${height}" role="img" aria-label="${label}: ${message}">
  <linearGradient id="s" x2="0" y2="100%">
    <stop offset="0" stop-color="#bbb" stop-opacity=".1"/>
    <stop offset="100%" stop-opacity=".1"/>
  </linearGradient>
  <clipPath id="r">
    <rect width="${totalWidth}" height="${height}" rx="3" fill="#fff"/>
  </clipPath>
  <g clip-path="url(#r)">
    <rect width="${labelWidth}" height="${height}" fill="${bgLeft}"/>
    <rect x="${labelWidth}" width="${msgWidth}" height="${height}" fill="${bgRight}"/>
    <rect width="${totalWidth}" height="${height}" fill="url(#s)"/>
  </g>
  <g fill="#fff" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif" text-rendering="geometricPrecision" font-size="11">
    <text aria-hidden="true" x="${labelX}" y="15" fill="#010101" fill-opacity=".3">${label}</text>
    <text x="${labelX}" y="14">${label}</text>
    <text aria-hidden="true" x="${msgX}" y="15" fill="#010101" fill-opacity=".3">${message}</text>
    <text x="${msgX}" y="14" font-weight="bold">${message}</text>
  </g>
</svg>`;
}
