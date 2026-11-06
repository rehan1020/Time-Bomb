import { describe, it, expect } from 'vitest';
import { parseFile } from '../src/parse.js';

describe('Parser Fuzzing & Resilience (WP15)', () => {
  it('fails soft on corrupt random unicode and binary chunks', () => {
    // Generate pseudo-random fuzzed strings
    const fuzzInputs = [
      '\x00\x01\x02\xFF\xFE\xFD',
      '{"unclosed": {"nested": [1, 2, ',
      'def unclosed_func(x, y:\n  if x > :\n    return',
      '---\n- valid: true\n  invalid: [unclosed, {foo:',
      'FROM node:18\nRUN "unclosed quote\nEXPOSE not_a_number',
      'const x: number = ;;; function () => {{{',
      'A'.repeat(50000), // Large string payload
      '{{{[[[(((', // Unbalanced brackets
      '/* unclosed comment\nwhile(true) {}',
    ];

    for (const input of fuzzInputs) {
      expect(() => {
        const parsed = parseFile('fuzzed.ts', input);
        expect(parsed.ast).toBeDefined();
        expect(parsed.contentHash).toBeDefined();
      }).not.toThrow();

      expect(() => {
        const parsed = parseFile('fuzzed.py', input);
        expect(parsed.ast).toBeDefined();
      }).not.toThrow();

      expect(() => {
        const parsed = parseFile('fuzzed.yaml', input);
        expect(parsed.ast).toBeDefined();
      }).not.toThrow();

      expect(() => {
        const parsed = parseFile('fuzzed.json', input);
        expect(parsed.ast).toBeDefined();
      }).not.toThrow();

      expect(() => {
        const parsed = parseFile('Dockerfile', input);
        expect(parsed.ast).toBeDefined();
      }).not.toThrow();
    }
  });

  it('fails soft on deeply nested JSON structures without stack overflow', () => {
    let deep = '{"a": 1}';
    for (let i = 0; i < 100; i++) {
      deep = `{"nest": ${deep}}`;
    }

    const parsed = parseFile('deep.json', deep);
    expect(parsed.ast.type).toBe('json_document');
    expect(parsed.diagnostics).toHaveLength(0);
  });
});
