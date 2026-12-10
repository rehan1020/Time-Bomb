import { performance } from 'node:perf_hooks';
import { ALL_DETECTORS } from '../packages/detectors/dist/index.js';
import { ALL_EXTRACTORS } from '../packages/extractors/dist/index.js';
import { parseFile } from '../packages/parsers/dist/index.js';
import { TimebombClock, DEFAULT_TIMEBOMB_CONFIG } from '../packages/core/dist/index.js';

const inputs = {
  repeating_100k: 'const secretKey = "' + 'A'.repeat(100000) + '";\n',
  repeating_1M: 'const secretKey = "' + 'A'.repeat(1000000) + '";\n',
  digits_50k: 'const num = ' + '9'.repeat(50000) + ';\n',
  assign_100k: 'a=1;'.repeat(25000) + '\n',
  quotes_20k: '"'.repeat(20000) + '\n',
  backslashes_20k: '\\'.repeat(20000) + '\n',
};

const clock = new TimebombClock('2026-12-10T00:00:00.000Z');

// Warmup
for (const detector of ALL_DETECTORS) {
  const p = parseFile('test.js', 'const x = 1;\n');
  detector.detect({
    files: [
      {
        path: 'test.js',
        relativePath: 'test.js',
        content: 'const x = 1;\n',
        contentHash: 'h',
        sizeBytes: 13,
        language: p.language,
      },
    ],
    clock,
    config: DEFAULT_TIMEBOMB_CONFIG,
  });
}
for (const extractor of ALL_EXTRACTORS) {
  const p = parseFile('test.js', 'const x = 1;\n');
  extractor.extract({
    files: [
      {
        path: 'test.js',
        relativePath: 'test.js',
        content: 'const x = 1;\n',
        contentHash: 'h',
        sizeBytes: 13,
        language: p.language,
      },
    ],
    config: DEFAULT_TIMEBOMB_CONFIG,
  });
}

console.log('| Component | Input | Time (ms) |');
console.log('| :--- | :--- | :--- |');

for (const [inputName, content] of Object.entries(inputs)) {
  const parsed = parseFile('src/test.js', content);
  const fileObj = {
    path: 'src/test.js',
    relativePath: 'src/test.js',
    content,
    contentHash: 'hash_' + inputName,
    sizeBytes: content.length,
    language: parsed.language,
  };

  for (const detector of ALL_DETECTORS) {
    const start = performance.now();
    try {
      detector.detect({
        files: [fileObj],
        clock,
        config: DEFAULT_TIMEBOMB_CONFIG,
      });
      const duration = performance.now() - start;
      console.log(`| detector:${detector.id} | ${inputName} | ${duration.toFixed(2)} ms |`);
    } catch (e) {
      console.log(`| detector:${detector.id} | ${inputName} | ERROR: ${e.message} |`);
    }
  }

  for (const extractor of ALL_EXTRACTORS) {
    const start = performance.now();
    try {
      extractor.extract({
        files: [fileObj],
        config: DEFAULT_TIMEBOMB_CONFIG,
      });
      const duration = performance.now() - start;
      console.log(`| extractor:${extractor.name} | ${inputName} | ${duration.toFixed(2)} ms |`);
    } catch (e) {
      console.log(`| extractor:${extractor.name} | ${inputName} | ERROR: ${e.message} |`);
    }
  }
}
