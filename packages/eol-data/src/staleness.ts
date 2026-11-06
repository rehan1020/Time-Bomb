import { EolSnapshot, StalenessWarning } from './types.js';
import { loadDefaultSnapshot } from './lookup.js';

const DEFAULT_STALENESS_THRESHOLD_DAYS = 30;

/**
 * Checks whether an EOL snapshot is older than the configured staleness threshold.
 * Operates deterministically against the provided clock timestamp.
 *
 * @param snapshot The EOL snapshot to evaluate
 * @param now Injected current clock timestamp (string or Date)
 * @param maxAgeDays Maximum permitted snapshot age in days (defaults to 30)
 */
export function checkSnapshotStaleness(
  snapshot: EolSnapshot,
  now: string | Date,
  maxAgeDays: number = DEFAULT_STALENESS_THRESHOLD_DAYS,
): StalenessWarning {
  const nowDate = typeof now === 'string' ? new Date(now) : now;
  const genDate = new Date(snapshot.generatedAt);

  const diffMs = nowDate.getTime() - genDate.getTime();
  const ageDays = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
  const isStale = ageDays > maxAgeDays;

  return {
    isStale,
    ageDays,
    generatedAt: snapshot.generatedAt,
    warning: isStale
      ? `[EOL Staleness] Snapshot is ${ageDays} days old (threshold: ${maxAgeDays} days). Vendored data generated at ${snapshot.generatedAt}. Run offline refresh to update.`
      : undefined,
  };
}

/**
 * Convenience helper to check staleness on the default vendored snapshot.
 */
export function checkDefaultSnapshotStaleness(
  now: string | Date,
  maxAgeDays: number = DEFAULT_STALENESS_THRESHOLD_DAYS,
): StalenessWarning {
  const snapshot = loadDefaultSnapshot();
  return checkSnapshotStaleness(snapshot, now, maxAgeDays);
}
