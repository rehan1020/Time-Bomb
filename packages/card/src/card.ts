import { FindingSeverity } from '@timebomb/schema';
import { escapeXmlSafe } from '@timebomb/redact';

export interface CardOptions {
  detectorId: string;
  detonatesAt: string | null;
  daysRemaining: number | null;
  severity: FindingSeverity;
  hardReach: number;
  degradedReach: number;
  repoRef?: string;
  title?: string;
}

const DEFAULT_SEVERITY_STYLE = { bg: '#64748b', text: '#ffffff', glow: 'rgba(100, 116, 139, 0.4)' };

const SEVERITY_COLORS: Record<FindingSeverity, { bg: string; text: string; glow: string }> = {
  critical: { bg: '#e11d48', text: '#ffffff', glow: 'rgba(225, 29, 72, 0.4)' },
  high: { bg: '#f97316', text: '#ffffff', glow: 'rgba(249, 115, 22, 0.4)' },
  medium: { bg: '#eab308', text: '#000000', glow: 'rgba(234, 179, 8, 0.4)' },
  low: { bg: '#3b82f6', text: '#ffffff', glow: 'rgba(59, 130, 246, 0.4)' },
  info: DEFAULT_SEVERITY_STYLE,
};

function escapeSvgText(unsafe: string): string {
  const scrubbed = unsafe
    .replace(/xlink:href\s*=/gi, 'data-blocked-href=')
    .replace(/javascript\s*:/gi, 'blocked:');
  return escapeXmlSafe(scrubbed);
}

export function renderCountdownCard(options: CardOptions): string {
  const sevConfig = SEVERITY_COLORS[options.severity] ?? DEFAULT_SEVERITY_STYLE;
  const repo = escapeSvgText(options.repoRef ?? 'repository');
  const detector = escapeSvgText(options.detectorId);
  const title = escapeSvgText(options.title ?? `${options.detectorId} Latent Failure`);
  const dateStr = escapeSvgText(
    options.detonatesAt ? (options.detonatesAt.split('T')[0] ?? 'Indefinite') : 'Indefinite',
  );

  let countdownText = 'INDEFINITE';
  let countdownSub = 'LATENT RISK DETECTED';
  let countdownColor = '#38bdf8';

  if (options.daysRemaining !== null) {
    if (options.daysRemaining <= 0) {
      countdownText = 'DETONATED';
      countdownSub = `${Math.abs(options.daysRemaining)} DAYS OVERDUE`;
      countdownColor = '#f43f5e';
    } else {
      countdownText = `${options.daysRemaining} DAYS`;
      countdownSub = 'UNTIL DETONATION';
      countdownColor =
        options.daysRemaining <= 30
          ? '#f43f5e'
          : options.daysRemaining <= 90
            ? '#fb923c'
            : '#38bdf8';
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#090d16"/>
      <stop offset="100%" stop-color="#0f172a"/>
    </linearGradient>
    <linearGradient id="card-border" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#334155"/>
      <stop offset="50%" stop-color="#f43f5e" stop-opacity="0.3"/>
      <stop offset="100%" stop-color="#1e293b"/>
    </linearGradient>
    <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="8" result="blur"/>
      <feComposite in="SourceGraphic" in2="blur" operator="over"/>
    </filter>
  </defs>

  <!-- Background -->
  <rect width="1200" height="630" fill="url(#bg)"/>

  <!-- Outer frame -->
  <rect x="40" y="40" width="1120" height="550" rx="20" fill="#131c31" stroke="url(#card-border)" stroke-width="2"/>

  <!-- Header Bar -->
  <g transform="translate(80, 80)">
    <text x="0" y="32" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="28" font-weight="900" fill="#f43f5e" letter-spacing="2">💣 TIMEBOMB</text>
    <text x="210" y="32" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="20" font-weight="500" fill="#64748b">| ${repo}</text>

    <!-- Severity pill -->
    <rect x="880" y="6" width="160" height="36" rx="18" fill="${sevConfig.bg}"/>
    <text x="960" y="30" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="16" font-weight="bold" fill="${sevConfig.text}" text-anchor="middle" letter-spacing="1">${options.severity.toUpperCase()}</text>
  </g>

  <!-- Title / Detector -->
  <g transform="translate(80, 160)">
    <text x="0" y="30" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="34" font-weight="bold" fill="#f8fafc">${title}</text>
    <text x="0" y="65" font-family="monospace" font-size="20" fill="#94a3b8">Detector: ${detector} • Detonates: ${dateStr}</text>
  </g>

  <!-- Center Countdown Box -->
  <g transform="translate(80, 270)">
    <rect width="480" height="260" rx="16" fill="#090d16" stroke="#334155" stroke-width="2"/>
    <text x="240" y="110" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="56" font-weight="900" fill="${countdownColor}" text-anchor="middle" filter="url(#glow)">${countdownText}</text>
    <text x="240" y="160" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="18" font-weight="bold" fill="#64748b" text-anchor="middle" letter-spacing="2">${countdownSub}</text>
    <text x="240" y="210" font-family="monospace" font-size="16" fill="#94a3b8" text-anchor="middle">Target Date: ${dateStr}</text>
  </g>

  <!-- Blast Radius Metrics Box -->
  <g transform="translate(600, 270)">
    <rect width="520" height="260" rx="16" fill="#090d16" stroke="#334155" stroke-width="2"/>
    <text x="40" y="55" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="20" font-weight="bold" fill="#f8fafc" letter-spacing="1">💥 BLAST RADIUS (LOWER BOUND)</text>

    <!-- Hard Reach Stat -->
    <g transform="translate(40, 85)">
      <rect width="200" height="130" rx="12" fill="#1e293b"/>
      <text x="100" y="65" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="44" font-weight="900" fill="#f43f5e" text-anchor="middle">${options.hardReach}</text>
      <text x="100" y="100" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="14" font-weight="bold" fill="#94a3b8" text-anchor="middle">HARD CASUALTIES</text>
    </g>

    <!-- Degraded Reach Stat -->
    <g transform="translate(280, 85)">
      <rect width="200" height="130" rx="12" fill="#1e293b"/>
      <text x="100" y="65" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="44" font-weight="900" fill="#fb923c" text-anchor="middle">${options.degradedReach}</text>
      <text x="100" y="100" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="14" font-weight="bold" fill="#94a3b8" text-anchor="middle">DEGRADED CASUALTIES</text>
    </g>
  </g>
</svg>`;
}
