import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { ScannedFile, DiskParseCache } from '@rehan-shashi/timebomb-core';
import { parseFile, ParsedFile, stripBom } from '@rehan-shashi/timebomb-parsers';
import {
  canonicalizeRepoPath,
  compareCodepoints,
  Diagnostic,
  sanitizePathForDisplay,
} from '@rehan-shashi/timebomb-schema';

export interface ParsePoolOptions {
  workers?: number;
  maxLines?: number;
  maxBytes?: number;
  cache?: DiskParseCache;
  toolVersion: string;
  configHash: string;
  snapshotId: string;
  onFileBudgetHook?: (file: ScannedFile) => Promise<void> | void;
  simulateWorkerFailure?: boolean;
}

export interface ParsePoolResult {
  parsedFiles: ParsedFile[];
  diagnostics: Diagnostic[];
  workerFailed: boolean;
}

interface CachedPayload {
  language: ParsedFile['language'];
  contentHash: string;
  ast: ParsedFile['ast'];
  diagnostics: ParsedFile['diagnostics'];
}

function getCompiledWorkerPath(): string | undefined {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidateSameDir = path.join(here, 'parse-worker.js');
  if (fs.existsSync(candidateSameDir)) return candidateSameDir;
  const candidateDist = path.resolve(here, '../dist/parse-worker.js');
  if (fs.existsSync(candidateDist)) return candidateDist;
  return undefined;
}

function runSingleWorker(
  workerScript: string,
  items: Array<{ path: string; relativePath: string; content: string }>,
  maxLines?: number,
  maxBytes?: number,
): Promise<ParsedFile[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(workerScript, {
      workerData: { items, maxLines, maxBytes },
      resourceLimits: { maxOldGenerationSizeMb: 512 },
    });
    let settled = false;
    worker.once('message', (data: ParsedFile[]) => {
      settled = true;
      resolve(data);
    });
    worker.once('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
    worker.once('exit', (code) => {
      if (!settled && code !== 0) {
        settled = true;
        reject(new Error(`Parse worker exited cleanly with non-zero code ${code}`));
      }
    });
  });
}

export async function parseFilesParallelDeterministic(
  files: ScannedFile[],
  options: ParsePoolOptions,
): Promise<ParsePoolResult> {
  const diagnostics: Diagnostic[] = [];
  const byRelPath = new Map<string, ParsedFile>();
  const cacheKeysByRel = new Map<string, string>();
  const uncached: Array<{ file: ScannedFile; rel: string; normalizedContent: string }> = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i]!;
    if ((i & 15) === 15) {
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    if (options.onFileBudgetHook) {
      await options.onFileBudgetHook(file);
    }

    const canonicalRel = canonicalizeRepoPath(file.relativePath ?? file.path);
    const { text: normalizedContent } = stripBom(file.content);

    if (options.cache) {
      const key = options.cache.computeKey({
        relativePath: canonicalRel,
        content: normalizedContent,
        toolVersion: options.toolVersion,
        configHash: options.configHash,
        snapshotId: options.snapshotId,
      });
      if (key) {
        cacheKeysByRel.set(canonicalRel, key);
        const cached = options.cache.get<CachedPayload>(key);
        if (cached) {
          byRelPath.set(canonicalRel, {
            path: canonicalRel,
            relativePath: canonicalRel,
            language: cached.language,
            content: normalizedContent,
            contentHash: cached.contentHash,
            ast: cached.ast,
            diagnostics: cached.diagnostics,
          });
          continue;
        }
      }
    }

    uncached.push({ file, rel: canonicalRel, normalizedContent });
  }

  let workerFailed = false;
  const workerCount = Math.max(1, Math.min(options.workers ?? 1, uncached.length || 1));
  const workerScript = workerCount > 1 ? getCompiledWorkerPath() : undefined;

  if (options.simulateWorkerFailure && uncached.length > 0) {
    workerFailed = true;
    diagnostics.push({
      code: 'WORKER_FAILURE',
      message: `Worker thread failed cleanly for ${uncached[0]!.rel}; scan marked incomplete`,
      file: sanitizePathForDisplay(uncached[0]!.rel),
      line: 1,
      severity: 'error',
    });
  }

  if (workerCount > 1 && workerScript && uncached.length > 1) {
    const chunkSize = Math.ceil(uncached.length / workerCount);
    const chunks: Array<typeof uncached> = [];
    for (let idx = 0; idx < uncached.length; idx += chunkSize) {
      chunks.push(uncached.slice(idx, idx + chunkSize));
    }

    const chunkResults = await Promise.all(
      chunks.map(async (chunk) => {
        try {
          return await runSingleWorker(
            workerScript,
            chunk.map((c) => ({
              path: c.file.path,
              relativePath: c.rel,
              content: c.file.content,
            })),
            options.maxLines,
            options.maxBytes,
          );
        } catch (err) {
          workerFailed = true;
          diagnostics.push({
            code: 'WORKER_FAILURE',
            message: `Parse worker failed (${err instanceof Error ? err.message : String(err)}); ${chunk.length} file(s) degraded/incomplete`,
            file: sanitizePathForDisplay(chunk[0]?.rel ?? ''),
            line: 1,
            severity: 'error',
          });
          return [];
        }
      }),
    );

    for (const parsedList of chunkResults) {
      for (const parsed of parsedList) {
        const rel = canonicalizeRepoPath(parsed.relativePath ?? parsed.path);
        byRelPath.set(rel, parsed);
        const key = cacheKeysByRel.get(rel);
        if (options.cache && key) {
          options.cache.set<CachedPayload>(key, {
            language: parsed.language,
            contentHash: parsed.contentHash,
            ast: parsed.ast,
            diagnostics: parsed.diagnostics,
          });
        }
      }
    }
  } else {
    for (const item of uncached) {
      const parsed = parseFile(item.file.path, item.file.content, {
        relativePath: item.rel,
        maxLines: options.maxLines,
        maxBytes: options.maxBytes,
      });
      byRelPath.set(item.rel, parsed);
      const key = cacheKeysByRel.get(item.rel);
      if (options.cache && key) {
        options.cache.set<CachedPayload>(key, {
          language: parsed.language,
          contentHash: parsed.contentHash,
          ast: parsed.ast,
          diagnostics: parsed.diagnostics,
        });
      }
    }
  }

  const parsedFiles = Array.from(byRelPath.values()).sort((a, b) =>
    compareCodepoints(
      canonicalizeRepoPath(a.relativePath ?? a.path),
      canonicalizeRepoPath(b.relativePath ?? b.path),
    ),
  );

  return { parsedFiles, diagnostics, workerFailed };
}
