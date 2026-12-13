import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  walkRepository,
  DEFAULT_TIMEBOMB_CONFIG,
  TimebombClock,
} from '@rehan-shashi/timebomb-core';
import { parseFile } from '@rehan-shashi/timebomb-parsers';
import { ALL_EXTRACTORS } from '@rehan-shashi/timebomb-extractors';
import { ALL_DETECTORS } from '@rehan-shashi/timebomb-detectors';
import { runPipeline } from '@rehan-shashi/timebomb';
import { renderMarkdownReport, renderSarifReport } from '@rehan-shashi/timebomb-report';

describe('Phase R9c & R11a: Deep Safety, Linear-Time Scanning & Boundary Stress Tests', () => {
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

  it('safety-100k-char-regex-bait: parses and runs detectors on 100,000-char line without ReDoS (< 3s)', () => {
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
    expect(elapsed).toBeLessThan(3000); // Hardened: must complete in under 3 seconds without backtracking
  });

  it('scan-linear-scaling: for each detector and extractor, time 100k vs 1M character adversarial lines and ratio stays under 20x', () => {
    const bait100k = `const secretKey = "${'A'.repeat(100000)}";\n`;
    const bait1M = `const secretKey = "${'A'.repeat(1000000)}";\n`;
    const parsed100k = parseFile('src/test.js', bait100k);
    const parsed1M = parseFile('src/test.js', bait1M);
    const clock = new TimebombClock('2026-12-10T00:00:00.000Z');
    // Allow lines up to 2M characters so we test regex scaling directly without cap skipping
    const noCapConfig = {
      ...DEFAULT_TIMEBOMB_CONFIG,
      limits: {
        ...DEFAULT_TIMEBOMB_CONFIG.limits,
        maxLineLength: 2000000,
      },
    };

    const file100k = {
      path: 'src/test.js',
      relativePath: 'src/test.js',
      content: bait100k,
      contentHash: 'hash100k',
      sizeBytes: bait100k.length,
      language: parsed100k.language,
    };
    const file1M = {
      path: 'src/test.js',
      relativePath: 'src/test.js',
      content: bait1M,
      contentHash: 'hash1M',
      sizeBytes: bait1M.length,
      language: parsed1M.language,
    };

    // Fixed warm-up
    for (const detector of ALL_DETECTORS) {
      detector.detect({ files: [file100k], clock, config: noCapConfig });
    }
    for (const extractor of ALL_EXTRACTORS) {
      extractor.extract({ files: [file100k], config: noCapConfig });
    }

    const minBatchedMs = (fn: () => void, batchSize = 5, trials = 5): number => {
      let best = Infinity;
      for (let t = 0; t < trials; t++) {
        const s = performance.now();
        for (let b = 0; b < batchSize; b++) fn();
        const elapsed = (performance.now() - s) / batchSize;
        if (elapsed < best) best = elapsed;
      }
      return best;
    };

    // Benchmark detectors
    for (const detector of ALL_DETECTORS) {
      const t100k = minBatchedMs(() =>
        detector.detect({ files: [file100k], clock, config: noCapConfig }),
      );
      const t1M = minBatchedMs(() =>
        detector.detect({ files: [file1M], clock, config: noCapConfig }),
      );

      const effective100k = Math.max(t100k, 0.5);
      const ratio = t1M / effective100k;
      expect(
        ratio,
        `Detector ${detector.id} exceeded linear ratio: 100k=${t100k.toFixed(2)}ms, 1M=${t1M.toFixed(2)}ms, ratio=${ratio.toFixed(2)}x`,
      ).toBeLessThan(20);
    }

    // Benchmark extractors
    for (const extractor of ALL_EXTRACTORS) {
      const t100k = minBatchedMs(() =>
        extractor.extract({ files: [file100k], config: noCapConfig }),
      );
      const t1M = minBatchedMs(() => extractor.extract({ files: [file1M], config: noCapConfig }));

      const effective100k = Math.max(t100k, 0.5);
      const ratio = t1M / effective100k;
      expect(
        ratio,
        `Extractor ${extractor.name} exceeded linear ratio: 100k=${t100k.toFixed(2)}ms, 1M=${t1M.toFixed(2)}ms, ratio=${ratio.toFixed(2)}x`,
      ).toBeLessThan(20);
    }
  });

  it('safety-long-line-budget: single 100k line scan completes < 3s and 1M line scan < 15s, emitting LINE_TOO_LONG', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'timebomb-budget-'));
    try {
      const file100k = path.join(tmp, 'file100k.js');
      fs.writeFileSync(file100k, `const secretKey = "${'A'.repeat(100000)}";\n`);

      const start100k = performance.now();
      const res100k = await runPipeline({
        repoPath: tmp,
        now: '2026-12-10T00:00:00.000Z',
      });
      const elapsed100k = performance.now() - start100k;
      expect(elapsed100k).toBeLessThan(3000); // Under 3s budget

      const diag100k = res100k.report.diagnostics?.find((d) => d.code === 'LINE_TOO_LONG');
      expect(diag100k).toBeDefined();
      expect(diag100k!.file).toBe('file100k.js');
      expect(diag100k!.line).toBe(1);

      fs.unlinkSync(file100k);

      const file1M = path.join(tmp, 'file1M.js');
      fs.writeFileSync(file1M, `const secretKey = "${'A'.repeat(1000000)}";\n`);

      const start1M = performance.now();
      const res1M = await runPipeline({
        repoPath: tmp,
        now: '2026-12-10T00:00:00.000Z',
      });
      const elapsed1M = performance.now() - start1M;
      expect(elapsed1M).toBeLessThan(15000); // Under 15s budget

      const diag1M = res1M.report.diagnostics?.find((d) => d.code === 'LINE_TOO_LONG');
      expect(diag1M).toBeDefined();
      expect(diag1M!.file).toBe('file1M.js');
      expect(diag1M!.line).toBe(1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('long-line-diagnostic-wellformed: diagnostic sorted, repo-relative, present in all three output formats', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'timebomb-diag-wellformed-'));
    try {
      fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
      fs.writeFileSync(
        path.join(tmp, 'src/long.js'),
        `const x = 1;\nconst big = "${'Z'.repeat(25000)}";\n`,
      );

      const res = await runPipeline({
        repoPath: tmp,
        now: '2026-12-10T00:00:00.000Z',
      });

      const diag = res.report.diagnostics?.find((d) => d.code === 'LINE_TOO_LONG');
      expect(diag).toBeDefined();
      expect(diag!.file).toBe('src/long.js');
      expect(diag!.line).toBe(2);
      expect(diag!.severity).toBe('warning');

      // Check Markdown rendering
      const md = renderMarkdownReport(res.report);
      expect(md).toContain('## Diagnostics');
      expect(md).toContain('LINE_TOO_LONG');
      expect(md).toContain('src/long.js:2');

      // Check SARIF rendering
      const sarif = renderSarifReport(res.report);
      const sarifResult = sarif.runs[0]?.results?.find((r: any) => r.ruleId === 'LINE_TOO_LONG');
      expect(sarifResult).toBeDefined();
      expect(sarifResult.locations[0].physicalLocation.artifactLocation.uri).toBe('src/long.js');
      expect(sarifResult.locations[0].physicalLocation.region.startLine).toBe(2);

      // Check JSON serialization
      const jsonStr = JSON.stringify(res.report);
      expect(jsonStr).toContain('"code":"LINE_TOO_LONG"');
      expect(jsonStr).toContain('"file":"src/long.js"');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('long-line-det: two directories produce byte-identical outputs with long lines', async () => {
    const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'timebomb-det-a-'));
    const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'timebomb-det-b-'));
    try {
      const content = `const a = 1;\nconst b = "${'K'.repeat(30000)}";\n`;
      fs.writeFileSync(path.join(dirA, 'app.js'), content);
      fs.writeFileSync(path.join(dirB, 'app.js'), content);

      const resA = await runPipeline({ repoPath: dirA, now: '2026-12-10T00:00:00.000Z' });
      const resB = await runPipeline({ repoPath: dirB, now: '2026-12-10T00:00:00.000Z' });

      // JSON byte identical
      expect(JSON.stringify(resA.report)).toBe(JSON.stringify(resB.report));

      // Markdown byte identical
      expect(renderMarkdownReport(resA.report)).toBe(renderMarkdownReport(resB.report));

      // SARIF byte identical
      expect(JSON.stringify(renderSarifReport(resA.report))).toBe(
        JSON.stringify(renderSarifReport(resB.report)),
      );
    } finally {
      fs.rmSync(dirA, { recursive: true, force: true });
      fs.rmSync(dirB, { recursive: true, force: true });
    }
  });
});
