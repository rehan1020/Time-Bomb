import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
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
 * Checks if a relative path matches simple ignore patterns.
 */
function isIgnored(relPath: string, ignorePatterns: string[]): boolean {
  const normalized = relPath.replace(/\\/g, '/');
  for (const pattern of ignorePatterns) {
    // Basic glob matcher for **/<name>/** or *.<ext>
    const cleanPattern = pattern.replace(/^\*\*\//, '').replace(/\/\*\*$/, '');
    if (normalized.includes(cleanPattern)) {
      return true;
    }
    if (pattern.startsWith('*.') && normalized.endsWith(pattern.slice(1))) {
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
    entries.sort((a, b) => a.name.localeCompare(b.name));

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
    return relA.localeCompare(relB);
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

  skipped.sort((a, b) => a.path.localeCompare(b.path));

  return { files, skipped };
}
