import { describe, it, expect } from 'vitest';
import { parseFile, detectLanguage, ParserCache } from '../src/index.js';
import fs from 'node:fs';
import path from 'node:path';

const FIXTURES_DIR = path.resolve(__dirname, '../../../fixtures/wp2-parsers');

describe('Multi-Language Parsers Engine (WP2 Acceptance Criteria)', () => {
  it('parses TypeScript files (.ts)', () => {
    const file = path.join(FIXTURES_DIR, 'sample.ts');
    const content = fs.readFileSync(file, 'utf-8');
    const parsed = parseFile(file, content);

    expect(parsed.language).toBe('typescript');
    expect(parsed.ast).toBeDefined();
    expect(parsed.diagnostics.length).toBe(0);
    expect(parsed.contentHash).toBeDefined();
  });

  it('parses JavaScript files (.js)', () => {
    const file = path.join(FIXTURES_DIR, 'sample.js');
    const content = fs.readFileSync(file, 'utf-8');
    const parsed = parseFile(file, content);

    expect(parsed.language).toBe('javascript');
    expect(parsed.ast).toBeDefined();
    expect(parsed.diagnostics.length).toBe(0);
  });

  it('parses Python files (.py)', () => {
    const file = path.join(FIXTURES_DIR, 'sample.py');
    const content = fs.readFileSync(file, 'utf-8');
    const parsed = parseFile(file, content);

    expect(parsed.language).toBe('python');
    expect(parsed.ast).toBeDefined();
    expect(parsed.diagnostics.length).toBe(0);
  });

  it('parses YAML files (.yaml / .yml)', () => {
    const file = path.join(FIXTURES_DIR, 'sample.yaml');
    const content = fs.readFileSync(file, 'utf-8');
    const parsed = parseFile(file, content);

    expect(parsed.language).toBe('yaml');
    expect(parsed.ast).toBeDefined();
    expect(parsed.diagnostics.length).toBe(0);
  });

  it('parses Dockerfiles (Dockerfile)', () => {
    const file = path.join(FIXTURES_DIR, 'Dockerfile');
    const content = fs.readFileSync(file, 'utf-8');
    const parsed = parseFile(file, content);

    expect(parsed.language).toBe('dockerfile');
    expect(parsed.ast).toBeDefined();
    expect(parsed.diagnostics.length).toBe(0);
  });

  it('parses JSON files (.json)', () => {
    const file = path.join(FIXTURES_DIR, 'sample.json');
    const content = fs.readFileSync(file, 'utf-8');
    const parsed = parseFile(file, content);

    expect(parsed.language).toBe('json');
    expect(parsed.ast).toBeDefined();
    expect(parsed.diagnostics.length).toBe(0);
  });

  it('caches parse results by content hash', () => {
    const cache = new ParserCache();
    const file = path.join(FIXTURES_DIR, 'sample.ts');
    const content = fs.readFileSync(file, 'utf-8');

    const first = parseFile(file, content, { cache });
    const second = parseFile(file, content, { cache });

    expect(first).toBe(second); // Exact cached reference
  });

  it('fails soft on malformed YAML (diagnostic recorded, no crash)', () => {
    const file = path.join(FIXTURES_DIR, 'malformed.yaml');
    const content = fs.readFileSync(file, 'utf-8');

    expect(() => parseFile(file, content)).not.toThrow();
    const parsed = parseFile(file, content);
    expect(parsed.diagnostics.length).toBeGreaterThan(0);
    expect(parsed.diagnostics[0]?.severity).toBe('error');
  });
});
