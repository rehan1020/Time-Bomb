import { FindingSeverity } from '@rehan-shashi/timebomb-schema';
import { escapeXmlSafe } from '@rehan-shashi/timebomb-redact';

export interface CardOptions {
  detectorId: string;
  detonatesAt: string | null;
  daysRemaining: number | null;
  severity: FindingSeverity;
  hardReach: number;
  degradedReach: number;
  exactCount?: number;
  heuristicCount?: number;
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

function clampText(raw: string, maxChars: number): string {
  if (raw.length <= maxChars) return raw;
  return `${raw.slice(0, Math.max(0, maxChars - 3))}...`;
}

function escapeSvgText(unsafe: string): string {
  const scrubbed = unsafe
    .replace(/xlink:href\s*=/gi, 'data-blocked-href=')
    .replace(/javascript\s*:/gi, 'blocked:');
  return escapeXmlSafe(scrubbed);
}

export function renderCountdownCard(options: CardOptions): string {
  const sevConfig = SEVERITY_COLORS[options.severity] ?? DEFAULT_SEVERITY_STYLE;
  const repo = escapeSvgText(clampText(options.repoRef ?? 'repository', 48));
  const detector = escapeSvgText(clampText(options.detectorId, 32));
  const title = escapeSvgText(
    clampText(options.title ?? `${options.detectorId} Latent Failure`, 72),
  );
  const dateStr = escapeSvgText(
    options.detonatesAt ? (options.detonatesAt.split('T')[0] ?? 'Indefinite') : 'Indefinite',
  );
  const exactCount = options.exactCount ?? 0;
  const heuristicCount = options.heuristicCount ?? 0;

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

  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect x="40" y="40" width="1120" height="550" rx="20" fill="#131c31" stroke="url(#card-border)" stroke-width="2"/>

  <g transform="translate(80, 80)">
    <text x="0" y="32" font-family="system-ui, sans-serif" font-size="28" font-weight="900" fill="#f43f5e" letter-spacing="2">TIMEBOMB</text>
    <text x="210" y="32" font-family="system-ui, sans-serif" font-size="20" font-weight="500" fill="#94a3b8">| ${repo}</text>

    <g transform="translate(880, 0)">
      <rect width="160" height="40" rx="20" fill="${sevConfig.bg}" filter="url(#glow)"/>
      <text x="80" y="26" font-family="system-ui, sans-serif" font-size="16" font-weight="800" fill="${sevConfig.text}" text-anchor="middle" letter-spacing="1">${escapeSvgText(options.severity.toUpperCase())}</text>
    </g>
  </g>

  <g transform="translate(80, 180)">
    <text x="0" y="0" font-family="ui-monospace, monospace" font-size="18" font-weight="700" fill="#38bdf8" letter-spacing="1">${detector}</text>
    <text x="0" y="45" font-family="system-ui, sans-serif" font-size="34" font-weight="700" fill="#f8fafc">${title}</text>
  </g>

  <g transform="translate(80, 290)">
    <rect width="480" height="190" rx="16" fill="#090d16" stroke="#1e293b" stroke-width="2"/>
    <text x="40" y="95" font-family="system-ui, sans-serif" font-size="68" font-weight="900" fill="${countdownColor}" letter-spacing="-1">${escapeSvgText(countdownText)}</text>
    <text x="40" y="135" font-family="system-ui, sans-serif" font-size="16" font-weight="700" fill="#94a3b8" letter-spacing="2">${escapeSvgText(countdownSub)}</text>
    <text x="40" y="165" font-family="ui-monospace, monospace" font-size="14" fill="#64748b">TRIGGER DATE: ${dateStr}</text>
  </g>

  <g transform="translate(600, 290)">
    <rect width="520" height="190" rx="16" fill="#090d16" stroke="#1e293b" stroke-width="2"/>
    <text x="35" y="45" font-family="system-ui, sans-serif" font-size="16" font-weight="700" fill="#94a3b8" letter-spacing="2">BLAST RADIUS &amp; CONFIDENCE</text>

    <text x="35" y="110" font-family="system-ui, sans-serif" font-size="52" font-weight="900" fill="#f43f5e">${options.hardReach}</text>
    <text x="35" y="140" font-family="system-ui, sans-serif" font-size="14" font-weight="600" fill="#f8fafc">HARD CASUALTIES</text>

    <line x1="260" y1="70" x2="260" y2="155" stroke="#1e293b" stroke-width="2"/>

    <text x="295" y="110" font-family="system-ui, sans-serif" font-size="52" font-weight="900" fill="#fb923c">${options.degradedReach}</text>
    <text x="295" y="140" font-family="system-ui, sans-serif" font-size="14" font-weight="600" fill="#f8fafc">DEGRADED CASUALTIES</text>

    <text x="35" y="170" font-family="ui-monospace, monospace" font-size="13" fill="#94a3b8">Exact: ${exactCount} | Heuristic: ${heuristicCount}</text>
  </g>

  <g transform="translate(80, 540)">
    <text x="0" y="0" font-family="system-ui, sans-serif" font-size="13" fill="#64748b">Automated static analysis (lower-bound reach); verify evidence in full report.</text>
    <text x="1040" y="0" font-family="ui-monospace, monospace" font-size="13" fill="#475569" text-anchor="end">zero-network • deterministic</text>
  </g>
</svg>`;
}
