import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { compareCodepoints } from '@timebomb/schema';
import { TimebombConfig } from './config.js';

export interface ScannedFile {
  path: string;
  relativePath: string;
  content: string;
  contentHash: string;
  sizeBytes: number;
}

export type SkipReason =
  'binary_file' | 'size_exceeded' | 'max_files_reached' | 'symlink_outside_root' | 'ignored';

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
  const normalized = relPath.replace(/\\/g, '/');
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

  if (!fs.existsSync(resolvedRoot)) {
    throw new Error(`Repository root does not exist: ${resolvedRoot}`);
  }

  // Collect all file paths recursively
  const allEntries: string[] = [];

  function traverse(currentDir: string): void {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    // Sort entries deterministically by name
    entries.sort((a, b) => compareCodepoints(a.name, b.name));

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      const relPath = path
        .relative(resolvedRoot, fullPath)
        .replace(/\\/g, '/')
        .replace(/^\.\//, '');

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

  // Sort collected files lexicographically by relative path for cross-platform determinism
  allEntries.sort((a, b) => {
    const relA = path.relative(resolvedRoot, a).replace(/\\/g, '/').replace(/^\.\//, '');
    const relB = path.relative(resolvedRoot, b).replace(/\\/g, '/').replace(/^\.\//, '');
    return compareCodepoints(relA, relB);
  });

  for (const filePath of allEntries) {
    const relativePath = path
      .relative(resolvedRoot, filePath)
      .replace(/\\/g, '/')
      .replace(/^\.\//, '');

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

      const buffer = fs.readFileSync(filePath);
      if (isBinaryBuffer(buffer)) {
        skipped.push({ path: relativePath, reason: 'binary_file' });
        continue;
      }

      const content = buffer.toString('utf-8');
      const contentHash = createHash('sha256').update(content).digest('hex');

      files.push({
        path: filePath,
        relativePath,
        content,
        contentHash,
        sizeBytes: stat.size,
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
