import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EolSnapshot, RuntimeEolResult, ActionDeprecationResult, EolCycle } from './types.js';

let cachedSnapshot: EolSnapshot | null = null;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Loads the vendored default EOL snapshot from disk.
 * Caches in-memory after first read. Zero network access.
 */
export function loadDefaultSnapshot(): EolSnapshot {
  if (cachedSnapshot) {
    return cachedSnapshot;
  }

  // Look in same directory or data directory (supporting both src and dist layouts)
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
 * Normalizes common product aliases to standard snapshot keys.
 */
function normalizeProduct(product: string): string {
  const p = product.trim().toLowerCase();
  switch (p) {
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
      return 'java';
    case 'alpine':
    case 'alpine-linux':
      return 'alpine';
    case 'ubuntu':
      return 'ubuntu';
    case 'debian':
      return 'debian';
    default:
      return p;
  }
}

/**
 * Extracts a candidate cycle identifier from a version string.
 * Supports patterns like "v18.19.0", "^18.0.0", "3.8.10", ">=3.8", "22".
 */
function extractCycle(product: string, version: string): string {
  // Strip leading v, =, ^, ~, >=, <=, etc.
  const cleaned = version.replace(/^[v=^~><\s]+/, '').trim();
  // Strip container image tag flavors like "-alpine", "-slim", "-bullseye"
  const tagBase = cleaned.split('-')[0] || cleaned;
  const parts = tagBase.split('.');

  if (parts.length === 0 || !parts[0]) {
    return tagBase;
  }

  // Products where cycles are major only (e.g. Node 18, Java 17, Debian 11)
  if (product === 'nodejs' || product === 'java' || product === 'debian') {
    return parts[0];
  }

  // Products where cycles are major.minor (e.g. Python 3.8, Go 1.22, Alpine 3.20, Ubuntu 22.04)
  if (parts.length >= 2 && parts[1]) {
    return `${parts[0]}.${parts[1]}`;
  }

  return parts[0];
}

/**
 * Queries the EOL status for a runtime or base OS container image.
 *
 * @param product Product name (e.g. "nodejs", "python", "alpine")
 * @param version Version or semver string (e.g. "18.19.0", "3.8")
 * @param now Injected current clock timestamp
 * @param snapshot Optional custom snapshot (defaults to vendored snapshot)
 */
export function lookupRuntimeEol(
  product: string,
  version: string,
  now: string | Date,
  snapshot?: EolSnapshot,
): RuntimeEolResult | null {
  const data = snapshot ?? loadDefaultSnapshot();
  const normProduct = normalizeProduct(product);
  const cycleKey = extractCycle(normProduct, version);

  // Search runtimes, then operatingSystems
  const cycles: EolCycle[] | undefined =
    data.runtimes[normProduct] ?? data.operatingSystems[normProduct];

  if (!cycles || cycles.length === 0) {
    return null;
  }

  const cycleMatch = cycles.find((c) => c.cycle === cycleKey);
  if (!cycleMatch) {
    return null;
  }

  const nowDate = typeof now === 'string' ? new Date(now) : now;
  let isEol = false;
  let daysRemaining: number | null = null;
  const eolVal = cycleMatch.eol;

  if (typeof eolVal === 'string') {
    const eolDate = new Date(`${eolVal}T23:59:59.999Z`);
    const diffMs = eolDate.getTime() - nowDate.getTime();
    daysRemaining = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    isEol = daysRemaining <= 0;
  } else if (typeof eolVal === 'boolean') {
    isEol = eolVal;
    daysRemaining = isEol ? 0 : null;
  }

  return {
    product: normProduct,
    version,
    cycle: cycleMatch.cycle,
    eolDate: eolVal,
    isEol,
    daysRemaining,
    lts: cycleMatch.lts,
  };
}

/**
 * Checks if a GitHub Action reference is marked deprecated in CI deadlines.
 *
 * @param actionRef E.g. "actions/checkout@v2"
 * @param now Injected current clock timestamp
 * @param snapshot Optional custom snapshot (defaults to vendored snapshot)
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
  // Strip minor version if looking for major version tag (e.g. v2.1.0 -> v2)
  const majorVersion = rawVersion.split('.')[0] || rawVersion;

  const match = data.githubActions.find(
    (dep) =>
      dep.action.toLowerCase() === actionName.toLowerCase() &&
      (dep.version === rawVersion || dep.version === majorVersion),
  );

  if (!match) {
    return null;
  }

  const nowDate = typeof now === 'string' ? new Date(now) : now;
  const depDate = new Date(match.deprecatedAt);

  if (depDate.getTime() <= nowDate.getTime()) {
    return {
      ...match,
      isDeprecated: true,
    };
  }

  return null;
}
