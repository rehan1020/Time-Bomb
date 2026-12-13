import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  canonicalizeRepoPath,
  compareCodepoints,
  type Environment,
} from '@rehan-shashi/timebomb-schema';
import { TimebombConfig, EnvRule } from './config.js';

export interface ScannedFile {
  path: string;
  relativePath: string;
  rawRelativePath?: string;
  content: string;
  contentHash: string;
  sizeBytes: number;
  hadBom?: boolean;
  replacedInvalidUtf8?: boolean;
  envTag?: Environment;
}

export type SkipReason =
  | 'binary_file'
  | 'unsupported_cert_container'
  | 'utf16_encoding'
  | 'size_exceeded'
  | 'total_bytes_exceeded'
  | 'max_files_reached'
  | 'symlink_outside_root'
  | 'symlink_skipped'
  | 'non_regular_file'
  | 'unreadable_file'
  | 'submodule_skipped'
  | 'generated_file'
  | 'bare_repository'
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

export interface WalkTestHooks {
  lstatOverride?: (targetPath: string) => fs.Stats;
  readBoundedOverride?: (targetPath: string, maxBytes: number) => Buffer | null;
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
 * Sniffs if a file is binary or an archive/document by checking:
 * 1. Magic signatures (PDF, ZIP, GZIP, PNG, ELF, RAR, 7z, TAR)
 * 2. NUL bytes in the first 8KB
 * 3. High ratio (>30%) of non-printable control characters in the first 8KB
 */
export function isBinaryBuffer(buffer: Buffer): boolean {
  if (buffer.length >= 4) {
    // ZIP/JAR/DOCX (PK\x03\x04)
    if (buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
      return true;
    }
    // ELF (\x7fELF)
    if (buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) {
      return true;
    }
    // PNG (\x89PNG)
    if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
      return true;
    }
    // PDF (%PDF-)
    if (
      buffer.length >= 5 &&
      buffer[0] === 0x25 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x44 &&
      buffer[3] === 0x46 &&
      buffer[4] === 0x2d
    ) {
      return true;
    }
    // GZIP (\x1f\x8b)
    if (buffer[0] === 0x1f && buffer[1] === 0x8b) {
      return true;
    }
    // RAR (Rar!)
    if (buffer[0] === 0x52 && buffer[1] === 0x61 && buffer[2] === 0x72 && buffer[3] === 0x21) {
      return true;
    }
  }
  if (buffer.length > 262 && buffer.toString('ascii', 257, 262) === 'ustar') {
    return true;
  }

  const checkLen = Math.min(buffer.length, 8000);
  if (checkLen === 0) return false;

  let controlCount = 0;
  for (let i = 0; i < checkLen; i++) {
    const b = buffer[i]!;
    if (b === 0x00) {
      return true;
    }
    if (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d) {
      controlCount++;
    }
  }
  return controlCount / checkLen > 0.3;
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
export function matchesGlob(relPath: string, pattern: string): boolean {
  return getGlobRegex(pattern).test(canonicalizeRepoPath(relPath));
}

/**
 * Evaluates Git `.gitignore` semantics (ADR 005):
 * - Comments (#) and blank lines ignored (escaped \# allowed)
 * - Trailing spaces stripped unless escaped (\ )
 * - Negation (!) reverses match
 * - Trailing slash (/) restricts match to directories
 * - Leading slash (/) or internal slash anchors to root; otherwise matches at any depth
 */
export function matchesGitignore(relPath: string, rules: string[], isDir: boolean): boolean {
  const norm = canonicalizeRepoPath(relPath);
  let ignored = false;

  for (const rawRule of rules) {
    // Strip unescaped trailing spaces
    const trimmed = rawRule.replace(/(?<!\\) +$/, '');
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    let pat = trimmed;
    let negate = false;
    if (pat.startsWith('!')) {
      negate = true;
      pat = pat.slice(1);
    } else if (pat.startsWith('\\#') || pat.startsWith('\\!')) {
      pat = pat.slice(1);
    }

    let dirOnly = false;
    if (pat.endsWith('/')) {
      dirOnly = true;
      pat = pat.slice(0, -1);
    }
    if (dirOnly && !isDir) {
      continue;
    }
    if (!pat) continue;

    const rootAnchored = pat.startsWith('/') || pat.includes('/');
    const cleanPat = pat.startsWith('/') ? pat.slice(1) : pat;
    const effectivePat = rootAnchored ? cleanPat : `**/${cleanPat}`;

    const matched =
      getGlobRegex(effectivePat).test(norm) ||
      (!rootAnchored && norm === cleanPat) ||
      (dirOnly && getGlobRegex(`${effectivePat}/**`).test(norm));

    if (matched) {
      ignored = !negate;
    }
  }

  return ignored;
}

/**
 * Classifies a repository-relative file path into an Environment tag.
 * Precedence: config.envRules (first match) > vendor > test > docs > examples > dev > prod.
 */
export function classifyEnvironment(relPath: string, envRules?: EnvRule[]): Environment {
  const norm = canonicalizeRepoPath(relPath);

  if (envRules && envRules.length > 0) {
    for (const rule of envRules) {
      if (matchesGlob(norm, rule.pattern)) {
        return rule.env;
      }
    }
  }

  if (/(?:^|\/)(?:vendor|third_party|external)(?:\/|$)/.test(norm)) {
    return 'vendor';
  }
  if (
    /(?:^|\/)(?:test|tests|__tests__|fixtures|\.github\/workflows)(?:\/|$)/.test(norm) ||
    /\.(?:test|spec)\.[^/]+$/.test(norm)
  ) {
    return 'test';
  }
  if (/(?:^|\/)(?:docs|doc)(?:\/|$)/.test(norm)) {
    return 'docs';
  }
  if (/(?:^|\/)(?:examples|example|samples)(?:\/|$)/.test(norm)) {
    return 'examples';
  }
  if (/(?:^|\/)(?:scripts|tools|\.vscode|\.devcontainer)(?:\/|$)/.test(norm)) {
    return 'dev';
  }
  return 'prod';
}

/**
 * Detects generated or minified content deterministically.
 */
export function isGeneratedOrMinified(relPath: string, content: string): boolean {
  const norm = canonicalizeRepoPath(relPath);
  if (norm.endsWith('.min.js') || norm.endsWith('.bundle.js') || norm.endsWith('.map')) {
    return true;
  }

  const lines = content.split(/\r\n|\r|\n/);
  const head = lines.slice(0, 20).join('\n');
  if (
    /@generated\b/.test(head) ||
    /Code generated by .* DO NOT EDIT/i.test(head) ||
    /DO NOT EDIT\b/.test(head) ||
    /\/\/# sourceMappingURL=/.test(head) ||
    /\/\*# sourceMappingURL=/.test(head)
  ) {
    return true;
  }

  if ((lines[0]?.length ?? 0) > 5000 && lines.length <= 3) {
    // True minified JS/CSS blobs have low whitespace (< 2%) and high syntax punctuation (> 5%),
    // distinguishing them from files containing a single long string/data line (handled by LINE_TOO_LONG).
    const sample = lines[0]!.slice(0, 4096);
    let spaces = 0;
    let punct = 0;
    for (let i = 0; i < sample.length; i++) {
      const ch = sample[i]!;
      if (ch === ' ' || ch === '\t') spaces++;
      else if (ch === ';' || ch === ',' || ch === '(' || ch === ')' || ch === '{' || ch === '}') {
        punct++;
      }
    }
    if (spaces / sample.length < 0.02 && punct / sample.length > 0.05) {
      return true;
    }
  }
  return false;
}

/**
 * Bounded, TOCTOU-safe regular-file reader:
 * Uses `openSync` + `fstatSync` + chunked reads capped at `maxBytes + 1` so procfs/sparse
 * or concurrently growing files never cause unbounded allocation or infinite reads.
 */
function readFileBounded(
  filePath: string,
  maxBytes: number,
  hooks?: WalkTestHooks,
):
  | { status: 'ok'; buffer: Buffer }
  | { status: 'size_exceeded'; readBytes: number }
  | { status: 'non_regular' } {
  if (hooks?.readBoundedOverride) {
    const custom = hooks.readBoundedOverride(filePath, maxBytes);
    if (custom !== null) {
      if (custom.length > maxBytes) {
        return { status: 'size_exceeded', readBytes: custom.length };
      }
      return { status: 'ok', buffer: custom };
    }
  }

  const fd = fs.openSync(filePath, 'r');
  try {
    const fstat = fs.fstatSync(fd);
    if (!fstat.isFile()) {
      return { status: 'non_regular' };
    }
    if (fstat.size > maxBytes) {
      return { status: 'size_exceeded', readBytes: fstat.size };
    }

    const chunks: Buffer[] = [];
    let totalRead = 0;
    const chunkSize = 65536;
    const scratch = Buffer.allocUnsafe(chunkSize);

    while (true) {
      const remaining = maxBytes + 1 - totalRead;
      const toRead = Math.min(chunkSize, remaining);
      if (toRead <= 0) break;
      const bytesRead = fs.readSync(fd, scratch, 0, toRead, totalRead);
      if (bytesRead === 0) break;
      totalRead += bytesRead;
      if (totalRead > maxBytes) {
        return { status: 'size_exceeded', readBytes: totalRead };
      }
      chunks.push(Buffer.from(scratch.subarray(0, bytesRead)));
    }

    return { status: 'ok', buffer: Buffer.concat(chunks, totalRead) };
  } finally {
    fs.closeSync(fd);
  }
}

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
 * Iteratively walks a repository directory deterministically (R14: zero recursion stack overflow,
 * safe non-regular/symlink/submodule/TOCTOU handling, optional .gitignore support).
 */
export async function walkRepository(
  repoRoot: string,
  config: TimebombConfig,
  hooks?: WalkTestHooks,
): Promise<WalkResult> {
  const resolvedRoot = path.resolve(repoRoot);
  const files: ScannedFile[] = [];
  const skipped: SkippedFile[] = [];
  const maxBytes = config.limits.maxFileSizeKb * 1024;
  const maxTotalBytes = config.limits.maxTotalBytes ?? 50 * 1024 * 1024;
  let totalBytesRead = 0;

  const lstatFn = hooks?.lstatOverride ?? ((p: string) => fs.lstatSync(p));

  if (!fs.existsSync(resolvedRoot)) {
    throw new Error(`Repository root does not exist: ${resolvedRoot}`);
  }
  const rootStat = lstatFn(resolvedRoot);
  if (rootStat.isFile()) {
    throw new Error(`Repository root is a file, expected a directory: ${resolvedRoot}`);
  }
  if (!rootStat.isDirectory()) {
    throw new Error(`Repository root is not a directory: ${resolvedRoot}`);
  }
  const realRoot = (() => {
    try {
      return fs.realpathSync(resolvedRoot);
    } catch {
      return resolvedRoot;
    }
  })();

  // Detect bare git repository (HEAD + objects + refs without working tree source files)
  if (
    fs.existsSync(path.join(resolvedRoot, 'HEAD')) &&
    fs.existsSync(path.join(resolvedRoot, 'objects')) &&
    fs.existsSync(path.join(resolvedRoot, 'refs')) &&
    !fs.existsSync(path.join(resolvedRoot, '.git'))
  ) {
    skipped.push({
      path: '.',
      reason: 'bare_repository',
      details: 'Bare git repository has no checked-out working tree to scan',
    });
    return { files, skipped };
  }

  // Optional .gitignore support (ADR 005: opt-in via respectGitignore + presence of .git)
  let gitignoreRules: string[] = [];
  if (config.respectGitignore && fs.existsSync(path.join(resolvedRoot, '.git'))) {
    const gitignorePath = path.join(resolvedRoot, '.gitignore');
    if (fs.existsSync(gitignorePath) && lstatFn(gitignorePath).isFile()) {
      gitignoreRules = fs.readFileSync(gitignorePath, 'utf-8').split(/\r\n|\r|\n/);
    }
  }

  // Iterative DFS stack traversal (avoids call-stack overflow on arbitrarily deep trees)
  const allEntries: string[] = [];
  const dirStack: string[] = [resolvedRoot];

  while (dirStack.length > 0) {
    const currentDir = dirStack.pop()!;
    let dirEntries: fs.Dirent[];
    try {
      dirEntries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch (err) {
      const rawRel = path
        .relative(resolvedRoot, currentDir)
        .replace(/\\/g, '/')
        .replace(/^\.\//, '');
      skipped.push({
        path: canonicalizeRepoPath(rawRel) || '.',
        reason: 'unreadable_file',
        details: `Directory read failed: ${String(err)}`,
      });
      continue;
    }

    dirEntries.sort((a, b) => compareCodepoints(a.name, b.name));

    // Check if a subdirectory is a nested repository or submodule (.git present inside subdir)
    if (currentDir !== resolvedRoot && dirEntries.some((e) => e.name === '.git')) {
      const rawRel = path
        .relative(resolvedRoot, currentDir)
        .replace(/\\/g, '/')
        .replace(/^\.\//, '');
      skipped.push({
        path: canonicalizeRepoPath(rawRel),
        reason: 'submodule_skipped',
        details: 'Skipped nested repository or git submodule without descending',
      });
      continue;
    }

    const subdirsToPush: string[] = [];

    for (const entry of dirEntries) {
      // Root worktree .git file or .git directory: never read or traverse
      if (currentDir === resolvedRoot && entry.name === '.git') {
        skipped.push({ path: '.git', reason: 'ignored' });
        continue;
      }

      const fullPath = path.join(currentDir, entry.name);
      const rawRel = path.relative(resolvedRoot, fullPath).replace(/\\/g, '/').replace(/^\.\//, '');
      const relPath = canonicalizeRepoPath(rawRel);

      if (isIgnored(relPath, config.ignore)) {
        skipped.push({ path: relPath, reason: 'ignored' });
        continue;
      }

      let st: fs.Stats;
      try {
        st = lstatFn(fullPath);
      } catch (err) {
        skipped.push({
          path: relPath,
          reason: 'unreadable_file',
          details: `lstat failed: ${String(err)}`,
        });
        continue;
      }

      // Symlink & junction safety: never follow symlinks by default
      if (st.isSymbolicLink() || entry.isSymbolicLink()) {
        try {
          const realTarget = fs.realpathSync(fullPath);
          const relToRoot = path
            .relative(realRoot, realTarget)
            .replace(/\\/g, '/')
            .replace(/^\.\//, '');
          if (relToRoot.startsWith('..') || path.isAbsolute(relToRoot)) {
            skipped.push({ path: relPath, reason: 'symlink_outside_root' });
          } else {
            skipped.push({ path: relPath, reason: 'symlink_skipped' });
          }
        } catch {
          skipped.push({ path: relPath, reason: 'symlink_outside_root' });
        }
        continue;
      }

      const isDir = st.isDirectory();
      if (!isDir && !st.isFile()) {
        skipped.push({
          path: relPath,
          reason: 'non_regular_file',
          details: 'Skipped non-regular filesystem entry (FIFO, socket, or device)',
        });
        continue;
      }

      if (gitignoreRules.length > 0 && matchesGitignore(relPath, gitignoreRules, isDir)) {
        skipped.push({ path: relPath, reason: 'ignored' });
        continue;
      }

      if (isDir) {
        subdirsToPush.push(fullPath);
      } else {
        allEntries.push(fullPath);
      }
    }

    // Push in reverse sorted order so stack pop visits directories in sorted codepoint order
    for (let i = subdirsToPush.length - 1; i >= 0; i--) {
      dirStack.push(subdirsToPush[i]!);
    }
  }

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
      const readRes = readFileBounded(filePath, maxBytes, hooks);
      if (readRes.status === 'non_regular') {
        skipped.push({
          path: relativePath,
          reason: 'non_regular_file',
          details: 'Skipped non-regular file during open',
        });
        continue;
      }
      if (readRes.status === 'size_exceeded') {
        skipped.push({
          path: relativePath,
          reason: 'size_exceeded',
          details: `Size ${readRes.readBytes}B exceeds cap ${maxBytes}B`,
        });
        continue;
      }

      const buffer = readRes.buffer;
      if (totalBytesRead + buffer.length > maxTotalBytes) {
        skipped.push({
          path: relativePath,
          reason: 'total_bytes_exceeded',
          details: `Total repo bytes budget ${maxTotalBytes}B exceeded`,
        });
        continue;
      }

      const lowerRel = relativePath.toLowerCase();
      if (
        lowerRel.endsWith('.p12') ||
        lowerRel.endsWith('.pfx') ||
        lowerRel.endsWith('.jks') ||
        lowerRel.endsWith('.keystore')
      ) {
        skipped.push({
          path: relativePath,
          reason: 'unsupported_cert_container',
          details:
            'Binary certificate container (.p12/.pfx/.jks/.keystore) requires password decryption; skipped deterministically',
        });
        continue;
      }

      // Support raw binary ASN.1 DER certificates (.der / .cer starting with SEQUENCE 0x30) up to 64 KB
      if (
        (lowerRel.endsWith('.der') || lowerRel.endsWith('.cer')) &&
        buffer.length <= 65536 &&
        buffer.length >= 4 &&
        buffer[0] === 0x30 &&
        isBinaryBuffer(buffer)
      ) {
        const derMarker = `__TIMEBOMB_DER_BASE64__:${buffer.toString('base64')}`;
        const contentHash = createHash('sha256').update(derMarker).digest('hex');
        totalBytesRead += buffer.length;
        files.push({
          path: filePath,
          relativePath,
          rawRelativePath,
          content: derMarker,
          contentHash,
          sizeBytes: buffer.length,
          envTag: classifyEnvironment(relativePath, config.envRules),
        });
        continue;
      }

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
      if (config.skipGenerated !== false && isGeneratedOrMinified(relativePath, decoded.content)) {
        skipped.push({
          path: relativePath,
          reason: 'generated_file',
          details: 'Generated or minified file skipped by heuristic',
        });
        continue;
      }

      const contentHash = createHash('sha256').update(decoded.content).digest('hex');
      totalBytesRead += buffer.length;

      files.push({
        path: filePath,
        relativePath,
        rawRelativePath,
        content: decoded.content,
        contentHash,
        sizeBytes: buffer.length,
        hadBom: decoded.hadBom,
        replacedInvalidUtf8: decoded.replacedInvalidUtf8,
        envTag: classifyEnvironment(relativePath, config.envRules),
      });
    } catch (err) {
      skipped.push({
        path: relativePath,
        reason: 'unreadable_file',
        details: `Read failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  skipped.sort((a, b) => compareCodepoints(a.path, b.path));

  return { files, skipped };
}
