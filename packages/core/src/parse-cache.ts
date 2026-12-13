import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { stableStringify } from '@rehan-shashi/timebomb-schema';

export const PARSE_CACHE_FORMAT_VERSION = 1;

interface CachedEnvelope<T> {
  formatVersion: number;
  key: string;
  checksum: string;
  payload: T;
}

const SECRET_PATTERNS: RegExp[] = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{20,}\b/,
  /\bxox[baprs]-[0-9]{10,13}-[0-9A-Za-z-]+\b/,
  /\bsk_(?:live|test)_[0-9a-zA-Z]{16,}\b/,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/,
];

function containsSensitiveSecret(content: string): boolean {
  for (const re of SECRET_PATTERNS) {
    if (re.test(content)) return true;
  }
  return false;
}

function sha256Hex(data: string): string {
  return crypto.createHash('sha256').update(data, 'utf-8').digest('hex');
}

function computePayloadChecksum<T>(key: string, payload: T): string {
  return sha256Hex(`${PARSE_CACHE_FORMAT_VERSION}\0${key}\0${stableStringify(payload)}`);
}

/**
 * Deterministic, fail-soft content-hash parse cache stored strictly outside the scanned repository.
 * Atomic temp+rename writes prevent partial files under concurrent writers; checksum verification
 * ensures corrupt entries fall back cleanly to recomputation without affecting scan determinism.
 */
export class DiskParseCache {
  private readonly dir: string;
  private writeCounter = 0;

  constructor(cacheDir: string, repoPath: string) {
    const resolvedCache = path.resolve(cacheDir);
    const resolvedRepo = path.resolve(repoPath);
    if (resolvedCache === resolvedRepo || resolvedCache.startsWith(resolvedRepo + path.sep)) {
      throw new Error(
        `TBE-CACHE-DIR: Parse cache directory (${resolvedCache}) must be strictly outside scanned repository (${resolvedRepo})`,
      );
    }
    this.dir = resolvedCache;
    fs.mkdirSync(this.dir, { recursive: true });
  }

  public computeKey(params: {
    relativePath: string;
    content: string;
    toolVersion: string;
    configHash: string;
    snapshotId: string;
  }): string | undefined {
    // Never cache files that look like private keys, live tokens, or JWTs (SEC-1)
    if (containsSensitiveSecret(params.content)) {
      return undefined;
    }
    const contentDigest = sha256Hex(params.content);
    return sha256Hex(
      `${PARSE_CACHE_FORMAT_VERSION}\0${params.relativePath}\0${contentDigest}\0${params.toolVersion}\0${params.configHash}\0${params.snapshotId}`,
    );
  }

  public get<T>(key: string): T | undefined {
    const entryPath = path.join(this.dir, `${key}.json`);
    try {
      if (!fs.existsSync(entryPath)) return undefined;
      const raw = fs.readFileSync(entryPath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<CachedEnvelope<T>>;
      if (
        !parsed ||
        parsed.formatVersion !== PARSE_CACHE_FORMAT_VERSION ||
        parsed.key !== key ||
        typeof parsed.checksum !== 'string' ||
        parsed.payload === undefined
      ) {
        return undefined;
      }
      const expected = computePayloadChecksum(key, parsed.payload);
      if (parsed.checksum !== expected) {
        return undefined;
      }
      return parsed.payload;
    } catch {
      // Corrupt JSON or concurrent partial read: fall back cleanly to recompute
      return undefined;
    }
  }

  public set<T>(key: string, payload: T): void {
    const entryPath = path.join(this.dir, `${key}.json`);
    const tmpPath = path.join(this.dir, `.${key}.${process.pid}.${++this.writeCounter}.tmp`);
    const envelope: CachedEnvelope<T> = {
      formatVersion: PARSE_CACHE_FORMAT_VERSION,
      key,
      checksum: computePayloadChecksum(key, payload),
      payload,
    };
    try {
      fs.writeFileSync(tmpPath, stableStringify(envelope), 'utf-8');
      fs.renameSync(tmpPath, entryPath);
    } catch {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // Ignore cleanup failures
      }
    }
  }
}
