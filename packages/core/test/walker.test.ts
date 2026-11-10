import { describe, it, expect } from 'vitest';
import { walkRepository, DEFAULT_TIMEBOMB_CONFIG, compareCodepoints } from '../src/index.js';
import path from 'node:path';

const FIXTURES_DIR = path.resolve(__dirname, '../../../fixtures/wp2-parsers');

describe('Repository Walker', () => {
  it('walks repository deterministically and produces sorted relative paths', async () => {
    const result1 = await walkRepository(FIXTURES_DIR, DEFAULT_TIMEBOMB_CONFIG);
    const result2 = await walkRepository(FIXTURES_DIR, DEFAULT_TIMEBOMB_CONFIG);

    expect(result1.files.length).toBeGreaterThan(0);
    expect(result1.files.map((f) => f.relativePath)).toEqual(
      result2.files.map((f) => f.relativePath),
    );

    // Ensure sorted order
    const paths = result1.files.map((f) => f.relativePath);
    const sortedPaths = [...paths].sort(compareCodepoints);
    expect(paths).toEqual(sortedPaths);
  });

  it('sniffs and skips binary files', async () => {
    const result = await walkRepository(FIXTURES_DIR, DEFAULT_TIMEBOMB_CONFIG);
    const hasBinary = result.files.some((f) => f.relativePath.endsWith('.bin'));
    expect(hasBinary).toBe(false);

    const binaryDiagnostic = result.skipped.find((s) => s.path.endsWith('.bin'));
    expect(binaryDiagnostic).toBeDefined();
    expect(binaryDiagnostic?.reason).toBe('binary_file');
  });

  it('computes contentHash for every scanned file', async () => {
    const result = await walkRepository(FIXTURES_DIR, DEFAULT_TIMEBOMB_CONFIG);
    for (const file of result.files) {
      expect(file.contentHash).toBeDefined();
      expect(file.contentHash.length).toBe(64); // SHA-256 hex
    }
  });

  it('respects file size limits', async () => {
    const customConfig = {
      ...DEFAULT_TIMEBOMB_CONFIG,
      limits: {
        ...DEFAULT_TIMEBOMB_CONFIG.limits,
        maxFileSizeKb: 0.001, // 1 byte limit
      },
    };
    const result = await walkRepository(FIXTURES_DIR, customConfig);
    expect(result.files.length).toBe(0);
    expect(result.skipped.some((s) => s.reason === 'size_exceeded')).toBe(true);
  });
});
