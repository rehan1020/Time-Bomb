import { stableStringify } from '@rehan-shashi/timebomb-schema';

const GITHUB_NAME_REGEX = /^[A-Za-z0-9_.-]{1,100}$/;

const RESERVED_GITHUB_OWNERS = new Set([
  'settings',
  'orgs',
  'users',
  'topics',
  'explore',
  'marketplace',
  'sponsors',
  'features',
  'security',
  'login',
  'logout',
  'join',
  'about',
  'contact',
  'pricing',
  'site',
  'assets',
  'api',
  'gist',
  'raw',
  'notifications',
  'issues',
  'pulls',
  'new',
]);

export type GitHubUrlParseResult =
  | {
      ok: true;
      owner: string;
      repo: string;
      canonicalKey: string;
      canonicalUrl: string;
    }
  | { ok: false; error: string };

/**
 * Strictly parses and canonicalizes GitHub repository URLs (SSRF / open-redirect / lookalike guard).
 */
export function parseGitHubRepoUrl(rawUrl: string): GitHubUrlParseResult {
  if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.length > 2048) {
    return { ok: false, error: 'Invalid URL' };
  }
  const lowerRaw = rawUrl.toLowerCase();
  if (rawUrl.includes('..') || rawUrl.includes('\\') || lowerRaw.includes('%2e%2e')) {
    return { ok: false, error: 'Path traversal segments are forbidden' };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: 'Invalid URL' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only https:// URLs are permitted' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URL userinfo is forbidden' };
  }
  if (parsed.port) {
    return { ok: false, error: 'Explicit ports are forbidden' };
  }

  // Exact ASCII github.com only (rejects unicode homoglyphs / punycode lookalikes)
  const hostLower = parsed.hostname.toLowerCase();
  if (hostLower !== 'github.com') {
    return { ok: false, error: 'Only github.com repositories are supported' };
  }

  const rawSegments = parsed.pathname.split('/').filter(Boolean);
  if (rawSegments.length < 2) {
    return { ok: false, error: 'URL must identify both <owner> and <repo>' };
  }

  const owner = rawSegments[0]!;
  let repo = rawSegments[1]!;
  if (repo.endsWith('.git')) {
    repo = repo.slice(0, -4);
  }

  if (
    owner === '.' ||
    owner === '..' ||
    repo === '.' ||
    repo === '..' ||
    rawSegments.some((s) => s === '..')
  ) {
    return { ok: false, error: 'Path traversal segments are forbidden' };
  }

  if (!GITHUB_NAME_REGEX.test(owner) || !GITHUB_NAME_REGEX.test(repo)) {
    return { ok: false, error: 'Invalid GitHub owner or repository name' };
  }

  if (RESERVED_GITHUB_OWNERS.has(owner.toLowerCase())) {
    return { ok: false, error: 'Reserved GitHub path is not a repository owner' };
  }

  const canonicalOwner = owner.toLowerCase();
  const canonicalRepo = repo.toLowerCase();

  return {
    ok: true,
    owner,
    repo,
    canonicalKey: `github.com/${canonicalOwner}/${canonicalRepo}`,
    canonicalUrl: `https://github.com/${canonicalOwner}/${canonicalRepo}`,
  };
}

/**
 * Computes a cache key independent of attacker-controlled query parameters and fragments.
 */
export function buildEdgeCacheKey(kind: 'badge' | 'card' | 'swap', rawUrl: string): string {
  const parsed = parseGitHubRepoUrl(rawUrl);
  if (!parsed.ok) {
    return `${kind}:invalid`;
  }
  return `${kind}:${parsed.canonicalKey}`;
}

function isPrivateOrLocalHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === '::1' ||
    lower === '::' ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('fe80:')
  ) {
    return true;
  }

  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

const ALLOWED_REMOTE_HOSTS = new Set(['github.com', 'api.github.com', 'codeload.github.com']);

/**
 * SSRF allowlist validator for any outbound metadata/archive verification.
 */
export function isAllowedRemoteUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    if (u.username || u.password || u.port) return false;
    if (isPrivateOrLocalHost(u.hostname)) return false;
    return ALLOWED_REMOTE_HOSTS.has(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Uniform response for inaccessible / private / missing repositories preventing enumeration.
 */
export function createUnavailableRepoResponse(): Response {
  return new Response(stableStringify({ error: 'Repository unavailable or not indexed' }), {
    status: 404,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

/**
 * Deterministic token-bucket rate limiter (keyed per IP + optional global budget).
 */
export class TokenBucketLimiter {
  private readonly capacity: number;
  private readonly refillPerSecond: number;
  private readonly buckets = new Map<string, { tokens: number; lastMs: number }>();

  constructor(options: { capacity: number; refillPerSecond: number }) {
    this.capacity = options.capacity;
    this.refillPerSecond = options.refillPerSecond;
  }

  public allow(key: string, nowMs: number): boolean {
    const cur = this.buckets.get(key);
    if (!cur) {
      this.buckets.set(key, { tokens: this.capacity - 1, lastMs: nowMs });
      return true;
    }
    const elapsedSec = Math.max(0, (nowMs - cur.lastMs) / 1000);
    const replenished = Math.min(this.capacity, cur.tokens + elapsedSec * this.refillPerSecond);
    if (replenished < 1) {
      cur.tokens = replenished;
      cur.lastMs = nowMs;
      return false;
    }
    cur.tokens = replenished - 1;
    cur.lastMs = nowMs;
    return true;
  }
}

export interface ArchiveEntryInput {
  path: string;
  type: 'file' | 'directory' | 'symlink' | 'hardlink';
  size: number;
  compressedSize: number;
}

export interface ArchiveValidationState {
  totalBytes: number;
  fileCount: number;
}

export function validateArchiveEntry(
  entry: ArchiveEntryInput,
  state: ArchiveValidationState,
  limits = {
    maxFileBytes: 10 * 1024 * 1024,
    maxTotalBytes: 50 * 1024 * 1024,
    maxFiles: 10_000,
    maxExpansionRatio: 100,
  },
): { ok: true } | { ok: false; reason: string } {
  if (entry.type === 'symlink' || entry.type === 'hardlink') {
    return { ok: false, reason: 'Archive symlinks and hardlinks are rejected' };
  }
  const normalized = entry.path.replace(/\\/g, '/');
  if (
    !normalized ||
    normalized.startsWith('/') ||
    /^[a-zA-Z]:/.test(normalized) ||
    normalized.split('/').includes('..') ||
    normalized.includes('\0')
  ) {
    return { ok: false, reason: 'Zip-slip / unsafe archive path rejected' };
  }
  if (state.fileCount + 1 > limits.maxFiles) {
    return { ok: false, reason: 'Archive file count limit exceeded' };
  }
  if (entry.size > limits.maxFileBytes || state.totalBytes + entry.size > limits.maxTotalBytes) {
    return { ok: false, reason: 'Archive expanded size limit exceeded' };
  }
  const ratio = entry.compressedSize > 0 ? entry.size / entry.compressedSize : entry.size;
  if (ratio > limits.maxExpansionRatio) {
    return { ok: false, reason: 'Decompression bomb expansion ratio exceeded' };
  }
  return { ok: true };
}

export function isRepoOptedOut(ownerRepo: string, optOutList: Set<string>): boolean {
  return optOutList.has(ownerRepo.trim().toLowerCase());
}
