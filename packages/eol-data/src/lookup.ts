import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareCodepoints } from '@rehan-shashi/timebomb-schema';
import {
  EolSnapshot,
  RuntimeEolResult,
  RuntimeEolResolution,
  ActionDeprecationResult,
  RunnerDeprecationResult,
  EolCycle,
} from './types.js';
import { minSatisfyingVersion, isBoundedRange } from './semver.js';

let cachedSnapshot: EolSnapshot | null = null;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DISTRO_CODENAMES: Record<string, { product: 'debian' | 'ubuntu'; cycle: string }> = {
  buster: { product: 'debian', cycle: '10' },
  bullseye: { product: 'debian', cycle: '11' },
  bookworm: { product: 'debian', cycle: '12' },
  trixie: { product: 'debian', cycle: '13' },
  bionic: { product: 'ubuntu', cycle: '18.04' },
  focal: { product: 'ubuntu', cycle: '20.04' },
  jammy: { product: 'ubuntu', cycle: '22.04' },
  noble: { product: 'ubuntu', cycle: '24.04' },
};

const ROLLING_TAGS = new Set(['latest', 'lts', 'stable', 'edge', 'nightly', 'canary']);

export interface ResolvedDockerTag {
  status: 'resolved' | 'scratch' | 'digest_only' | 'rolling_tag' | 'untagged' | 'unresolvable';
  product?: string;
  version?: string;
  distroCodename?: string;
  distroProduct?: string;
  distroCycle?: string;
  digest?: string;
  reason?: string;
}

/**
 * Resolves Docker image references with registry aliases, digests, rolling tags, scratch, and distro codenames.
 */
export function resolveDockerImageTag(rawImageRef: string): ResolvedDockerTag {
  const trimmed = rawImageRef.trim();
  if (!trimmed) {
    return { status: 'unresolvable', reason: 'Empty image reference' };
  }
  if (trimmed.toLowerCase() === 'scratch') {
    return { status: 'scratch' };
  }
  if (trimmed.includes('${') || trimmed.includes('$')) {
    return { status: 'unresolvable', reason: `Unresolved variable interpolation in "${trimmed}"` };
  }

  let refPart = trimmed;
  let digest: string | undefined;
  const digestIdx = trimmed.indexOf('@sha256:');
  if (digestIdx !== -1) {
    digest = trimmed.slice(digestIdx + 1);
    refPart = trimmed.slice(0, digestIdx);
  }

  const lastSlash = refPart.lastIndexOf('/');
  const lastColon = refPart.lastIndexOf(':');
  const hasTag = lastColon > lastSlash;

  const imagePath = hasTag ? refPart.slice(0, lastColon) : refPart;
  const tag = hasTag ? refPart.slice(lastColon + 1) : '';
  const normProduct = normalizeProduct(imagePath);

  if (digest && !hasTag) {
    return {
      status: 'digest_only',
      product: normProduct,
      digest,
      reason: `Digest-only image "${trimmed}" cannot be mapped offline without a version tag`,
    };
  }

  if (!hasTag) {
    return {
      status: 'untagged',
      product: normProduct,
      reason: `Untagged image "${trimmed}" defaults to :latest and cannot be pinned deterministically`,
    };
  }

  const lowerTag = tag.toLowerCase();
  if (ROLLING_TAGS.has(lowerTag)) {
    return {
      status: 'rolling_tag',
      product: normProduct,
      version: tag,
      reason: `Rolling tag ":${tag}" is unpinned offline`,
    };
  }

  // Distro codename as direct tag (e.g., debian:bookworm, ubuntu:jammy)
  const codenameMatch = DISTRO_CODENAMES[lowerTag];
  if (codenameMatch && (normProduct === 'debian' || normProduct === 'ubuntu')) {
    return {
      status: 'resolved',
      product: codenameMatch.product,
      version: codenameMatch.cycle,
      distroCodename: lowerTag,
      distroProduct: codenameMatch.product,
      distroCycle: codenameMatch.cycle,
      digest,
    };
  }

  // Check suffix codenames inside runtime tags e.g. 20.11.1-bookworm-slim
  let foundCodename: string | undefined;
  let foundDistro: { product: string; cycle: string } | undefined;
  for (const seg of lowerTag.split('-')) {
    if (DISTRO_CODENAMES[seg]) {
      foundCodename = seg;
      foundDistro = DISTRO_CODENAMES[seg];
      break;
    }
  }

  const versionPart = tag.split('-')[0] || tag;
  return {
    status: 'resolved',
    product: normProduct,
    version: versionPart,
    distroCodename: foundCodename,
    distroProduct: foundDistro?.product,
    distroCycle: foundDistro?.cycle,
    digest,
  };
}

/**
 * Loads the vendored default EOL snapshot from disk.
 * Caches in-memory after first read. Zero network access.
 */
export function loadDefaultSnapshot(): EolSnapshot {
  if (cachedSnapshot) {
    return cachedSnapshot;
  }

  const candidatePaths = [
    path.join(__dirname, 'data', 'eol-snapshot.json'),
    path.join(__dirname, '..', 'src', 'data', 'eol-snapshot.json'),
    path.join(__dirname, '..', 'data', 'eol-snapshot.json'),
  ];

  for (const candidate of candidatePaths) {
    if (fs.existsSync(candidate)) {
      const raw = fs.readFileSync(candidate, 'utf-8');
      cachedSnapshot = JSON.parse(raw) as EolSnapshot;
      return cachedSnapshot;
    }
  }

  throw new Error(
    `[EOL Data] Failed to locate vendored eol-snapshot.json. Looked in:\n${candidatePaths.join('\n')}`,
  );
}

/**
 * Normalizes common container registry paths & product aliases to canonical snapshot keys.
 */
export function normalizeProduct(product: string): string {
  const lower = product.trim().toLowerCase();
  const base = lower.split('/').pop() ?? lower;
  if (lower.includes('openjdk') || lower.includes('temurin') || lower.includes('corretto')) {
    return 'java';
  }
  switch (base) {
    case 'node':
    case 'node.js':
    case 'nodejs':
      return 'nodejs';
    case 'py':
    case 'python':
    case 'python3':
      return 'python';
    case 'golang':
    case 'go':
      return 'go';
    case 'java':
    case 'openjdk':
    case 'jdk':
      return 'java';
    case 'ruby':
      return 'ruby';
    case 'php':
      return 'php';
    case 'dotnet':
    case 'sdk':
    case 'aspnet':
      return 'dotnet';
    case 'alpine':
    case 'alpine-linux':
      return 'alpine';
    case 'ubuntu':
      return 'ubuntu';
    case 'debian':
      return 'debian';
    default:
      return base;
  }
}

function extractCycle(product: string, version: string): string {
  const cleaned = version.replace(/^[v=^~><\s]+/, '').trim();
  const tagBase = cleaned.split('-')[0] || cleaned;
  const parts = tagBase.split('.');

  if (parts.length === 0 || !parts[0]) {
    return tagBase;
  }

  if (product === 'nodejs' || product === 'java' || product === 'debian') {
    return parts[0];
  }

  if (parts.length >= 2 && parts[1]) {
    return `${parts[0]}.${parts[1]}`;
  }

  return parts[0];
}

function findMatchingCycle(cycles: EolCycle[], cycleKey: string): EolCycle | undefined {
  const exact = cycles.find((c) => c.cycle === cycleKey);
  if (exact) return exact;
  if (cycleKey.endsWith('.0')) {
    return cycles.find((c) => c.cycle === cycleKey.slice(0, -2));
  }
  if (!cycleKey.includes('.')) {
    return cycles.find((c) => c.cycle === `${cycleKey}.0`);
  }
  return undefined;
}

function parseIsoUtcMs(raw: string): number {
  const s = raw.includes('T') ? raw : `${raw}T00:00:00.000Z`;
  return Date.parse(s);
}

export interface ResolveRuntimeEolOptions {
  snapshot?: EolSnapshot;
  staleThresholdDays?: number;
}

/**
 * First-class EOL resolution returning `'eol' | 'supported' | 'unknown'` with provenance.
 * Never reports `'supported'` when cycle data is missing or snapshot is stale for newer releases.
 */
export function resolveRuntimeEol(
  product: string,
  version: string,
  now: string | Date,
  options: ResolveRuntimeEolOptions = {},
): RuntimeEolResolution {
  const data = options.snapshot ?? loadDefaultSnapshot();
  const staleThresholdDays = options.staleThresholdDays ?? 30;
  const normProduct = normalizeProduct(product);
  const snapshotId = data.id ?? `eol-snapshot-${data.version}`;
  const snapshotFetchDate = data.fetchDate ?? data.generatedAt;

  const nowMs = typeof now === 'string' ? parseIsoUtcMs(now) : now.getTime();
  const genMs = parseIsoUtcMs(snapshotFetchDate);
  const snapshotAgeDays = Math.max(0, Math.floor((nowMs - genMs) / 86_400_000));
  const isSnapshotStale = snapshotAgeDays > staleThresholdDays;

  const cycles: EolCycle[] | undefined =
    data.runtimes[normProduct] ?? data.operatingSystems[normProduct];

  if (!cycles || cycles.length === 0) {
    return {
      status: 'unknown',
      product: normProduct,
      version,
      daysRemaining: null,
      snapshotId,
      snapshotFetchDate,
      unknownReason: 'missing_product',
    };
  }

  const trimmedVer = version.trim().toLowerCase();
  let cycleMatch: EolCycle | undefined;
  if (trimmedVer === 'lts/*' || trimmedVer === 'lts') {
    const ltsCycles = cycles.filter((c) => c.lts);
    cycleMatch = ltsCycles[ltsCycles.length - 1];
  } else {
    const cycleKey = extractCycle(normProduct, version);
    cycleMatch = findMatchingCycle(cycles, cycleKey);
  }

  if (!cycleMatch) {
    return {
      status: 'unknown',
      product: normProduct,
      version,
      daysRemaining: null,
      snapshotId,
      snapshotFetchDate,
      unknownReason: isSnapshotStale ? 'stale_snapshot' : 'missing_cycle',
    };
  }

  let isEol = false;
  let daysRemaining: number | null = null;
  const eolVal = cycleMatch.eol;

  if (typeof eolVal === 'string') {
    const eolMs = Date.parse(`${eolVal}T23:59:59.999Z`);
    daysRemaining = Math.floor((eolMs - nowMs) / 86_400_000);
    isEol = daysRemaining <= 0;
  } else if (typeof eolVal === 'boolean') {
    isEol = eolVal;
    daysRemaining = isEol ? 0 : null;
  }

  // If snapshot is older than threshold and version is NOT known EOL, be conservative
  if (!isEol && isSnapshotStale) {
    return {
      status: 'unknown',
      product: normProduct,
      version,
      cycle: cycleMatch.cycle,
      eolDate: eolVal,
      extendedEol: cycleMatch.extendedEol,
      daysRemaining,
      lts: cycleMatch.lts,
      snapshotId,
      snapshotFetchDate,
      unknownReason: 'stale_snapshot',
    };
  }

  return {
    status: isEol ? 'eol' : 'supported',
    product: normProduct,
    version,
    cycle: cycleMatch.cycle,
    eolDate: eolVal,
    extendedEol: cycleMatch.extendedEol,
    daysRemaining,
    lts: cycleMatch.lts,
    snapshotId,
    snapshotFetchDate,
  };
}

export interface RangeEolResolution {
  resolution: RuntimeEolResolution;
  lowestSatisfyingCycle: string;
  bounded: boolean;
  confidence: 'exact' | 'heuristic';
  rationale: string;
}

/**
 * Evaluates a semver range (e.g. `>=20`, `>=16 <18`, `^18 || ^20`) against known snapshot cycles.
 * Policy: flags EOL when the lowest satisfying version is EOL; marks unbounded broad ranges (`>=20`) as heuristic.
 */
export function resolveSemverRangeEol(
  product: string,
  range: string,
  now: string | Date,
  options: ResolveRuntimeEolOptions = {},
): RangeEolResolution | null {
  const data = options.snapshot ?? loadDefaultSnapshot();
  const normProduct = normalizeProduct(product);
  const cycles = data.runtimes[normProduct] ?? data.operatingSystems[normProduct];
  if (!cycles || cycles.length === 0) return null;

  // If the requirement is a concrete pinned version or cycle (e.g. "14.0.0", "v20", "18.19"), resolve directly
  const trimmed = range.trim();
  if (/^v?\d+(?:\.\d+){0,2}$/.test(trimmed)) {
    const directRes = resolveRuntimeEol(normProduct, trimmed, now, options);
    if (directRes.status !== 'unknown' && directRes.cycle) {
      return {
        resolution: directRes,
        lowestSatisfyingCycle: directRes.cycle,
        bounded: true,
        confidence: 'exact',
        rationale: `pinned version "${trimmed}" maps directly to cycle "${directRes.cycle}"`,
      };
    }
  }

  const candidatesSet = new Set<string>();
  for (const c of cycles) {
    if (c.latest) candidatesSet.add(c.latest);
    const parts = c.cycle.split('.');
    if (parts.length === 1) candidatesSet.add(`${parts[0]}.0.0`);
    else if (parts.length === 2) candidatesSet.add(`${parts[0]}.${parts[1]}.0`);
    else candidatesSet.add(c.cycle);
  }
  const candidates = [...candidatesSet].sort(compareCodepoints);

  const minVer = minSatisfyingVersion(range, candidates);
  if (!minVer) return null;

  const matchedCycle =
    cycles.find((c) => c.latest === minVer) ??
    findMatchingCycle(cycles, extractCycle(normProduct, minVer)) ??
    cycles[0]!;
  const res = resolveRuntimeEol(normProduct, matchedCycle.cycle, now, options);
  const bounded = isBoundedRange(range);
  const confidence: 'exact' | 'heuristic' = bounded ? 'exact' : 'heuristic';
  const rationale = bounded
    ? `semver range "${range}" has lowest satisfying cycle "${matchedCycle.cycle}" (bounded)`
    : `semver range "${range}" permits newer active cycles, but lowest satisfying cycle "${matchedCycle.cycle}" is tracked against EOL ${String(res.eolDate)}`;

  return {
    resolution: res,
    lowestSatisfyingCycle: matchedCycle.cycle,
    bounded,
    confidence,
    rationale,
  };
}

/**
 * Queries the EOL status for a runtime or base OS container image (legacy API preserved for callers).
 */
export function lookupRuntimeEol(
  product: string,
  version: string,
  now: string | Date,
  snapshot?: EolSnapshot,
): RuntimeEolResult | null {
  const res = resolveRuntimeEol(product, version, now, {
    snapshot,
    staleThresholdDays: Number.MAX_SAFE_INTEGER,
  });
  if (res.status === 'unknown' || !res.cycle || res.eolDate === undefined) {
    return null;
  }
  return {
    product: res.product,
    version: res.version,
    cycle: res.cycle,
    eolDate: res.eolDate,
    extendedEol: res.extendedEol,
    isEol: res.status === 'eol',
    daysRemaining: res.daysRemaining,
    lts: res.lts,
  };
}

/**
 * Detects whether a GitHub Action reference is pinned to a 40-char commit SHA.
 */
export function isPinnedActionCommitSha(actionRef: string): boolean {
  const atIndex = actionRef.indexOf('@');
  if (atIndex === -1) return false;
  const ref = actionRef.slice(atIndex + 1).trim();
  return /^[0-9a-f]{40}$/i.test(ref);
}

/**
 * Checks if a GitHub Action reference is marked deprecated in CI deadlines.
 */
export function lookupActionDeprecation(
  actionRef: string,
  now: string | Date,
  snapshot?: EolSnapshot,
): ActionDeprecationResult | null {
  const data = snapshot ?? loadDefaultSnapshot();
  const atIndex = actionRef.indexOf('@');
  if (atIndex === -1) {
    return null;
  }

  const actionName = actionRef.slice(0, atIndex).trim();
  const rawVersion = actionRef.slice(atIndex + 1).trim();
  const majorVersion = rawVersion.split('.')[0] || rawVersion;

  const match = data.githubActions.find(
    (dep) =>
      dep.action.toLowerCase() === actionName.toLowerCase() &&
      (dep.version === rawVersion || dep.version === majorVersion),
  );

  if (!match) {
    return null;
  }

  const nowMs = typeof now === 'string' ? parseIsoUtcMs(now) : now.getTime();
  const depMs = parseIsoUtcMs(match.deprecatedAt);

  if (depMs <= nowMs) {
    return {
      ...match,
      isDeprecated: true,
    };
  }

  return null;
}

/**
 * Checks whether a GitHub Actions workflow `runs-on` runner label is deprecated in the snapshot.
 */
export function resolveRunnerDeprecation(
  runnerLabel: string,
  now: string | Date,
  snapshot?: EolSnapshot,
): RunnerDeprecationResult | null {
  const data = snapshot ?? loadDefaultSnapshot();
  const list = data.runnerDeprecations ?? [];
  const lower = runnerLabel.trim().toLowerCase();
  const match = list.find((r) => r.runner.toLowerCase() === lower);
  if (!match) return null;

  const nowMs = typeof now === 'string' ? parseIsoUtcMs(now) : now.getTime();
  const depMs = parseIsoUtcMs(match.deprecatedAt);
  if (depMs <= nowMs) {
    return {
      ...match,
      isDeprecated: true,
    };
  }
  return null;
}
