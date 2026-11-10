import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { walkRepository, DEFAULT_TIMEBOMB_CONFIG, TimebombClock } from '@timebomb/core';
import { parseFile } from '@timebomb/parsers';
import { ALL_EXTRACTORS } from '@timebomb/extractors';
import { ALL_DETECTORS } from '@timebomb/detectors';
import { runPipeline } from '@timebomb/cli';

describe('Phase R9c: Deep Safety and Boundary Stress Tests (W5)', () => {
  it('safety-symlink-outside-root: rejects symlinks pointing outside repository root', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'timebomb-symlink-root-'));
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'timebomb-symlink-outside-'));
    const outsideSecret = path.join(outside, 'confidential.pem');
    fs.writeFileSync(outsideSecret, 'PRIVATE KEY SHOULD NOT BE READ');

    const linkPath = path.join(tmp, 'secret-link');
    try {
      if (process.platform === 'win32') {
        fs.symlinkSync(outside, linkPath, 'junction');
      } else {
        fs.symlinkSync(outside, linkPath, 'dir');
      }

      const walkResult = await walkRepository(tmp, DEFAULT_TIMEBOMB_CONFIG);
      expect(walkResult.files.length).toBe(0);
      expect(walkResult.files.some((f) => f.content.includes('PRIVATE KEY'))).toBe(false);

      const symlinkSkipped = walkResult.skipped.find((s) => s.reason === 'symlink_outside_root');
      expect(symlinkSkipped).toBeDefined();
      expect(symlinkSkipped!.path).toBe('secret-link');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it('safety-oversized-file: skips files exceeding maxFileSizeKb with size_exceeded', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'timebomb-oversized-'));
    const largeFile = path.join(tmp, 'large-payload.txt');
    // Default maxFileSizeKb is 1024 KB = 1 MB; create 2 MB file
    const largeBuf = Buffer.alloc(2 * 1024 * 1024, 'X');
    fs.writeFileSync(largeFile, largeBuf);

    try {
      const walkResult = await walkRepository(tmp, DEFAULT_TIMEBOMB_CONFIG);
      expect(walkResult.files.length).toBe(0);

      const sizeSkipped = walkResult.skipped.find((s) => s.reason === 'size_exceeded');
      expect(sizeSkipped).toBeDefined();
      expect(sizeSkipped!.path).toBe('large-payload.txt');
      expect(sizeSkipped!.details).toContain('exceeds cap');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('safety-binary-file: skips binary files containing null bytes with binary_file', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'timebomb-binary-'));
    const binFile = path.join(tmp, 'compiled.so');
    const binBuf = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x00]);
    fs.writeFileSync(binFile, binBuf);

    try {
      const walkResult = await walkRepository(tmp, DEFAULT_TIMEBOMB_CONFIG);
      expect(walkResult.files.length).toBe(0);

      const binSkipped = walkResult.skipped.find((s) => s.reason === 'binary_file');
      expect(binSkipped).toBeDefined();
      expect(binSkipped!.path).toBe('compiled.so');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('safety-10k-line-dockerfile: parses and extracts 10,000-line Dockerfile within performance budget (< 5s)', () => {
    const dockerfileLines = ['FROM node:20-alpine\n'];
    for (let i = 0; i < 10000; i++) {
      dockerfileLines.push(`ENV KEY_${i}=value_${i}\n`);
    }
    const content = dockerfileLines.join('');

    const start = performance.now();
    const parsed = parseFile('Dockerfile', content);
    expect(parsed).toBeDefined();
    expect(parsed.diagnostics).toEqual([]);

    const dockerExtractor = ALL_EXTRACTORS.find((e) => e.name === 'docker');
    expect(dockerExtractor).toBeDefined();
    const extraction = dockerExtractor!.extract({
      files: [
        {
          path: 'Dockerfile',
          relativePath: 'Dockerfile',
          content,
          contentHash: 'hash',
          sizeBytes: content.length,
          language: parsed.language,
        },
      ],
      config: DEFAULT_TIMEBOMB_CONFIG,
    });

    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(5000); // Must finish in under 5 seconds
    expect(extraction.nodes.some((n) => n.label === 'node:20-alpine')).toBe(true);
  });

  it('safety-100k-char-regex-bait: parses and runs detectors on 100,000-char line without ReDoS (< 30s)', () => {
    const baitLine = `const secretKey = "${'A'.repeat(100000)}";\n`;
    const start = performance.now();

    const parsed = parseFile('src/heavy.js', baitLine);
    expect(parsed).toBeDefined();

    const clock = new TimebombClock('2026-12-10T00:00:00.000Z');
    for (const detector of ALL_DETECTORS) {
      const findings = detector.detect({
        files: [
          {
            path: 'src/heavy.js',
            relativePath: 'src/heavy.js',
            content: baitLine,
            contentHash: 'hash100k',
            sizeBytes: baitLine.length,
            language: parsed.language,
          },
        ],
        clock,
        config: DEFAULT_TIMEBOMB_CONFIG,
      });
      expect(Array.isArray(findings)).toBe(true);
    }

    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(30000); // Must complete in under 30 seconds without catastrophic backtracking
  }, 40000);
});
