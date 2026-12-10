import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { canonicalizeRepoPath, compareCodepoints } from '@timebomb/schema';
import { TimebombConfig } from './config.js';

export interface ScannedFile {
  path: string;
  relativePath: string;
  rawRelativePath?: string;
  content: string;
  contentHash: string;
  sizeBytes: number;
  hadBom?: boolean;
  replacedInvalidUtf8?: boolean;
}

export type SkipReason =
  | 'binary_file'
  | 'utf16_encoding'
  | 'size_exceeded'
  | 'total_bytes_exceeded'
  | 'max_files_reached'
  | 'symlink_outside_root'
  | 'ignored';

export interface SkippedFile {
  path: string;
  reason: SkipReason;
  details?: string;
}

export interface WalkResult {
  files: ScannedFile[];
  skipped: SkippedFile[];
}

/**
 * Detects UTF-16 encoding by BOM (FF FE / FE FF) or NUL-interleaved ASCII pattern
 * in the first 256 bytes so UTF-16 files receive an explicit policy diagnostic instead
 * of failing silently as opaque binary or platform-dependent text.
 */
export function isUtf16Buffer(buffer: Buffer): boolean {
  if (buffer.length >= 2) {
    if ((buffer[0] === 0xff && buffer[1] === 0xfe) || (buffer[0] === 0xfe && buffer[1] === 0xff)) {
      return true;
    }
  }
  const sampleLen = Math.min(buffer.length, 256);
  if (sampleLen >= 4) {
    let evenNul = 0;
    let oddNul = 0;
    const pairs = Math.floor(sampleLen / 2);
    for (let i = 0; i + 1 < sampleLen; i += 2) {
      if (buffer[i] === 0x00 && buffer[i + 1] !== 0x00) evenNul++;
      if (buffer[i + 1] === 0x00 && buffer[i] !== 0x00) oddNul++;
    }
    if (pairs >= 2 && (evenNul / pairs >= 0.75 || oddNul / pairs >= 0.75)) {
      return true;
    }
  }
  return false;
}

/**
 * Sniffs if a file is binary by inspecting the first 8KB for null bytes (0x00).
 */
export function isBinaryBuffer(buffer: Buffer): boolean {
  const checkLen = Math.min(buffer.length, 8000);
  for (let i = 0; i < checkLen; i++) {
    if (buffer[i] === 0x00) {
      return true;
    }
  }
  return false;
}

/**
 * Deterministically decodes a UTF-8 buffer in-repo, replacing invalid, overlong,
 * surrogate, or truncated byte sequences with U+FFFD (never relying on platform defaults),
 * and stripping a leading UTF-8 BOM (`0xEF 0xBB 0xBF`).
 */
export function decodeUtf8Deterministic(buffer: Buffer): {
  content: string;
  hadBom: boolean;
  replacedInvalidUtf8: boolean;
} {
  let start = 0;
  let hadBom = false;
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    hadBom = true;
    start = 3;
  }

  let replacedInvalidUtf8 = false;
  const chunks: string[] = [];
  let asciiStart = start;
  let i = start;

  const flushAscii = (end: number): void => {
    if (end > asciiStart) {
      chunks.push(buffer.toString('ascii', asciiStart, end));
    }
  };

  while (i < buffer.length) {
    const b0 = buffer[i]!;
    if (b0 < 0x80) {
      i++;
      continue;
    }

    flushAscii(i);
    if (b0 >= 0xc2 && b0 <= 0xdf) {
      const b1 = i + 1 < buffer.length ? buffer[i + 1]! : -1;
      if ((b1 & 0xc0) === 0x80) {
        const cp = ((b0 & 0x1f) << 6) | (b1 & 0x3f);
        chunks.push(String.fromCodePoint(cp));
        i += 2;
      } else {
        chunks.push('\uFFFD');
        replacedInvalidUtf8 = true;
        i += 1;
      }
    } else if (b0 >= 0xe0 && b0 <= 0xef) {
      const b1 = i + 1 < buffer.length ? buffer[i + 1]! : -1;
      const b2 = i + 2 < buffer.length ? buffer[i + 2]! : -1;
      const validCont = (b1 & 0xc0) === 0x80 && (b2 & 0xc0) === 0x80;
      const cp = validCont ? ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f) : -1;
      // Reject overlong (< 0x800) and UTF-16 surrogates (0xD800..0xDFFF)
      if (cp >= 0x800 && (cp < 0xd800 || cp > 0xdfff)) {
        chunks.push(String.fromCodePoint(cp));
        i += 3;
      } else {
        chunks.push('\uFFFD');
        replacedInvalidUtf8 = true;
        i += 1;
      }
    } else if (b0 >= 0xf0 && b0 <= 0xf4) {
      const b1 = i + 1 < buffer.length ? buffer[i + 1]! : -1;
      const b2 = i + 2 < buffer.length ? buffer[i + 2]! : -1;
      const b3 = i + 3 < buffer.length ? buffer[i + 3]! : -1;
      const validCont = (b1 & 0xc0) === 0x80 && (b2 & 0xc0) === 0x80 && (b3 & 0xc0) === 0x80;
      const cp = validCont
        ? ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f)
        : -1;
      if (cp >= 0x10000 && cp <= 0x10ffff) {
        chunks.push(String.fromCodePoint(cp));
        i += 4;
      } else {
        chunks.push('\uFFFD');
        replacedInvalidUtf8 = true;
        i += 1;
      }
    } else {
      chunks.push('\uFFFD');
      replacedInvalidUtf8 = true;
      i += 1;
    }
    asciiStart = i;
  }

  flushAscii(buffer.length);
  return {
    content: chunks.join(''),
    hadBom,
    replacedInvalidUtf8,
  };
}

/**
 * Converts a glob pattern to a RegExp for path-segment-aware matching.
 *
 * Supported glob features:
 * - Double-star matches zero or more path segments (including separators)
 * - Single star matches any characters within a single path segment (no slash)
 * - `?` matches exactly one non-separator character
 * - Literal characters are escaped for safe regex use
 *
 * The pattern is always anchored (full path match).
 */
function globToRegex(pattern: string): RegExp {
  const normalized = pattern.replace(/\\/g, '/');

  let regexStr = '';
  let i = 0;

  while (i < normalized.length) {
    const ch = normalized[i]!;

    if (ch === '*') {
      if (normalized[i + 1] === '*') {
        // Double-star: match zero or more path segments
        if (normalized[i + 2] === '/') {
          // Double-star-slash: zero or more segments then separator
          regexStr += '(?:.+/)?';
          i += 3;
        } else if (i + 2 === normalized.length) {
          // Double-star at end: match everything remaining
          regexStr += '.*';
          i += 2;
        } else {
          // Double-star followed by something other than slash or end
          regexStr += '[^/]*';
          i += 2;
        }
      } else {
        // Single star: match within one segment (no slash)
        regexStr += '[^/]*';
        i += 1;
      }
    } else if (ch === '?') {
      regexStr += '[^/]';
      i += 1;
    } else if ('.+^${}()|[]\\'.includes(ch)) {
      // Escape regex special characters
      regexStr += '\\' + ch;
      i += 1;
    } else {
      regexStr += ch;
      i += 1;
    }
  }

  return new RegExp('^' + regexStr + '$');
}

// Cache compiled regexes to avoid re-compilation on every file
const regexCache = new Map<string, RegExp>();

function getGlobRegex(pattern: string): RegExp {
  let re = regexCache.get(pattern);
  if (!re) {
    re = globToRegex(pattern);
    regexCache.set(pattern, re);
  }
  return re;
}

/**
 * Checks if a relative path matches any of the ignore patterns.
 *
 * Patterns follow gitignore-like glob semantics:
 * - Double-star-slash-dir-slash-double-star matches dir as exact segment at any depth
 * - Double-star-slash-star-dot-ext matches files ending in .ext at any depth
 * - dir/sub matches that exact relative path
 */
function isIgnored(relPath: string, ignorePatterns: string[]): boolean {
  const normalized = canonicalizeRepoPath(relPath);
  for (const pattern of ignorePatterns) {
    const re = getGlobRegex(pattern);
    if (re.test(normalized)) {
      return true;
    }
  }
  return false;
}

/**
 * Recursively walks a repository directory deterministically.
 */
export async function walkRepository(
  repoRoot: string,
  config: TimebombConfig,
): Promise<WalkResult> {
  const resolvedRoot = path.resolve(repoRoot);
  const files: ScannedFile[] = [];
  const skipped: SkippedFile[] = [];
  const maxBytes = config.limits.maxFileSizeKb * 1024;
  const maxTotalBytes = config.limits.maxTotalBytes ?? 50 * 1024 * 1024;
  let totalBytesRead = 0;

  if (!fs.existsSync(resolvedRoot)) {
    throw new Error(`Repository root does not exist: ${resolvedRoot}`);
  }

  // Collect all file paths recursively
  const allEntries: string[] = [];

  function traverse(currentDir: string): void {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    // Sort entries deterministically by canonical codepoint name
    entries.sort((a, b) => compareCodepoints(a.name, b.name));

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      const rawRel = path.relative(resolvedRoot, fullPath).replace(/\\/g, '/').replace(/^\.\//, '');
      const relPath = canonicalizeRepoPath(rawRel);

      // Check ignore
      if (isIgnored(relPath, config.ignore)) {
        skipped.push({ path: relPath, reason: 'ignored' });
        continue;
      }

      // Check symlink safety
      if (entry.isSymbolicLink()) {
        try {
          const realTarget = fs.realpathSync(fullPath);
          const relToRoot = path
            .relative(resolvedRoot, realTarget)
            .replace(/\\/g, '/')
            .replace(/^\.\//, '');
          if (relToRoot.startsWith('..') || path.isAbsolute(relToRoot)) {
            skipped.push({ path: relPath, reason: 'symlink_outside_root' });
            continue;
          }
        } catch {
          skipped.push({ path: relPath, reason: 'symlink_outside_root' });
          continue;
        }
      }

      if (entry.isDirectory()) {
        traverse(fullPath);
      } else if (entry.isFile()) {
        allEntries.push(fullPath);
      }
    }
  }

  traverse(resolvedRoot);

  // Sort collected files lexicographically by canonical relative path for cross-platform determinism
  allEntries.sort((a, b) => {
    const relA = canonicalizeRepoPath(path.relative(resolvedRoot, a));
    const relB = canonicalizeRepoPath(path.relative(resolvedRoot, b));
    return compareCodepoints(relA, relB);
  });

  for (const filePath of allEntries) {
    const rawRelativePath = path
      .relative(resolvedRoot, filePath)
      .replace(/\\/g, '/')
      .replace(/^\.\//, '');
    const relativePath = canonicalizeRepoPath(rawRelativePath);

    if (files.length >= config.limits.maxFiles) {
      skipped.push({
        path: relativePath,
        reason: 'max_files_reached',
        details: `Exceeded maxFiles limit of ${config.limits.maxFiles}`,
      });
      continue;
    }

    try {
      const stat = fs.statSync(filePath);
      if (stat.size > maxBytes) {
        skipped.push({
          path: relativePath,
          reason: 'size_exceeded',
          details: `Size ${stat.size}B exceeds cap ${maxBytes}B`,
        });
        continue;
      }

      if (totalBytesRead + stat.size > maxTotalBytes) {
        skipped.push({
          path: relativePath,
          reason: 'total_bytes_exceeded',
          details: `Total repo bytes budget ${maxTotalBytes}B exceeded`,
        });
        continue;
      }

      const buffer = fs.readFileSync(filePath);

      if (isUtf16Buffer(buffer)) {
        skipped.push({
          path: relativePath,
          reason: 'utf16_encoding',
          details: 'UTF-16 BOM or NUL-interleaved encoding detected; skipped deterministically',
        });
        continue;
      }

      if (isBinaryBuffer(buffer)) {
        skipped.push({ path: relativePath, reason: 'binary_file' });
        continue;
      }

      const decoded = decodeUtf8Deterministic(buffer);
      const contentHash = createHash('sha256').update(decoded.content).digest('hex');
      totalBytesRead += stat.size;

      files.push({
        path: filePath,
        relativePath,
        rawRelativePath,
        content: decoded.content,
        contentHash,
        sizeBytes: stat.size,
        hadBom: decoded.hadBom,
        replacedInvalidUtf8: decoded.replacedInvalidUtf8,
      });
    } catch (err) {
      skipped.push({
        path: relativePath,
        reason: 'binary_file',
        details: `Read failed: ${String(err)}`,
      });
    }
  }

  skipped.sort((a, b) => compareCodepoints(a.path, b.path));

  return { files, skipped };
}
