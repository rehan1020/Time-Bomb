import { createHash } from 'node:crypto';
import { stableStringify } from '@rehan-shashi/timebomb-schema';
import type { EolSnapshot, EolCycle } from './types.js';

export function computeSnapshotChecksum(snapshot: EolSnapshot): string {
  const canonicalPayload = {
    version: snapshot.version,
    schemaVersion: snapshot.schemaVersion ?? '1.0.0',
    id: snapshot.id ?? '',
    source: snapshot.source ?? '',
    fetchDate: snapshot.fetchDate ?? snapshot.generatedAt,
    upstreamCommit: snapshot.upstreamCommit ?? '',
    generatedAt: snapshot.generatedAt,
    runtimes: snapshot.runtimes,
    operatingSystems: snapshot.operatingSystems,
    githubActions: snapshot.githubActions,
    runnerDeprecations: snapshot.runnerDeprecations ?? [],
  };
  const digest = createHash('sha256')
    .update(stableStringify(canonicalPayload), 'utf-8')
    .digest('hex');
  return `sha256:${digest}`;
}

export function validateEolSnapshot(snapshot: EolSnapshot): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!snapshot || typeof snapshot !== 'object') {
    return { valid: false, errors: ['Snapshot must be a non-null object'] };
  }
  if (!snapshot.version || typeof snapshot.version !== 'string') {
    errors.push('Missing snapshot version');
  }
  if (!snapshot.generatedAt || isNaN(Date.parse(snapshot.generatedAt))) {
    errors.push('Missing or invalid generatedAt ISO timestamp');
  }
  if (!snapshot.runtimes || typeof snapshot.runtimes !== 'object') {
    errors.push('Missing runtimes map');
  }
  if (!snapshot.operatingSystems || typeof snapshot.operatingSystems !== 'object') {
    errors.push('Missing operatingSystems map');
  }
  if (!Array.isArray(snapshot.githubActions)) {
    errors.push('Missing githubActions array');
  }
  if (!snapshot.id || !snapshot.source || !snapshot.fetchDate) {
    errors.push('Missing provenance metadata (id, source, or fetchDate)');
  }
  if (!snapshot.checksum || !/^sha256:[0-9a-f]{64}$/.test(snapshot.checksum)) {
    errors.push('Missing or malformed sha256 checksum');
  } else {
    const expected = computeSnapshotChecksum(snapshot);
    if (snapshot.checksum !== expected) {
      errors.push(`Checksum mismatch: expected ${expected}, got ${snapshot.checksum}`);
    }
  }
  return { valid: errors.length === 0, errors };
}

export interface SnapshotRegression {
  product: string;
  cycle: string;
  previousEol: string;
  nextEol: string;
  deltaDaysBackwards: number;
}

/**
 * Checks that EOL dates did not silently move backwards by more than `maxBackwardDays`
 * between snapshot updates unless an explicit human `overrideNote` is supplied.
 */
export function checkSnapshotDatesBackward(
  prev: EolSnapshot,
  next: EolSnapshot,
  maxBackwardDays = 30,
  overrideNote?: string,
): { ok: boolean; regressions: SnapshotRegression[] } {
  const regressions: SnapshotRegression[] = [];

  const checkSection = (
    prevMap: Record<string, EolCycle[]>,
    nextMap: Record<string, EolCycle[]>,
  ) => {
    for (const [product, prevCycles] of Object.entries(prevMap)) {
      const nextCycles = nextMap[product];
      if (!nextCycles) continue;
      for (const pc of prevCycles) {
        if (typeof pc.eol !== 'string') continue;
        const nc =
          nextCycles.find((c) => c.cycle === pc.cycle) ??
          (pc.cycle.endsWith('.0')
            ? nextCycles.find((c) => c.cycle === pc.cycle.slice(0, -2))
            : !pc.cycle.includes('.')
              ? nextCycles.find((c) => c.cycle === `${pc.cycle}.0`)
              : undefined);
        if (!nc || typeof nc.eol !== 'string') continue;
        const prevMs = Date.parse(`${pc.eol}T00:00:00.000Z`);
        const nextMs = Date.parse(`${nc.eol}T00:00:00.000Z`);
        if (isNaN(prevMs) || isNaN(nextMs)) continue;
        const backwardDays = Math.floor((prevMs - nextMs) / 86_400_000);
        if (backwardDays > maxBackwardDays) {
          regressions.push({
            product,
            cycle: pc.cycle,
            previousEol: pc.eol,
            nextEol: nc.eol,
            deltaDaysBackwards: backwardDays,
          });
        }
      }
    }
  };

  checkSection(prev.runtimes, next.runtimes);
  checkSection(prev.operatingSystems, next.operatingSystems);

  if (regressions.length > 0 && overrideNote && overrideNote.trim().length > 0) {
    return { ok: true, regressions };
  }

  return { ok: regressions.length === 0, regressions };
}
