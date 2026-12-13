import { describe, it, expect } from 'vitest';
import { renderCountdownCard, renderBadge } from '../src/index.js';

describe('@rehan-shashi/timebomb-card renderer', () => {
  it('renders a valid SVG countdown card', () => {
    const svg = renderCountdownCard({
      detectorId: 'TB-CERT-001',
      detonatesAt: '2026-04-15T00:00:00.000Z',
      daysRemaining: 45,
      severity: 'critical',
      hardReach: 12,
      degradedReach: 5,
      repoRef: 'acme/backend',
      title: 'Production SSL Certificate Expiry',
    });

    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('viewBox="0 0 1200 630"');
    expect(svg).toContain('45 DAYS');
    expect(svg).toContain('CRITICAL');
    expect(svg).toContain('12');
    expect(svg).toContain('HARD CASUALTIES');
    expect(svg).toContain('5');
    expect(svg).toContain('DEGRADED CASUALTIES');
    expect(svg).toContain('acme/backend');
    expect(svg).toContain('TB-CERT-001');
  });

  it('renders detonated state when daysRemaining <= 0', () => {
    const svg = renderCountdownCard({
      detectorId: 'TB-EOL-001',
      detonatesAt: '2025-12-31T00:00:00.000Z',
      daysRemaining: -10,
      severity: 'high',
      hardReach: 3,
      degradedReach: 0,
    });

    expect(svg).toContain('DETONATED');
    expect(svg).toContain('10 DAYS OVERDUE');
  });

  it('renders a valid SVG status badge', () => {
    const badge = renderBadge({
      label: 'timebomb',
      message: '14 days',
      color: 'red',
    });

    expect(badge).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(badge).toContain('timebomb');
    expect(badge).toContain('14 days');
    expect(badge).toContain('#e11d48');
  });
});
