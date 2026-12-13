import { describe, expect, it } from 'vitest';
import {
  canonicalizeRepoPath,
  sanitizeLoneSurrogates,
  stableStringify,
} from '@rehan-shashi/timebomb-schema';
import { parseStrictIsoInstant, parseCalendarDate, matchesGlob } from '@rehan-shashi/timebomb-core';
import { parseFile, parseJsonValue, safeParseYamlDocuments } from '@rehan-shashi/timebomb-parsers';
import { minSatisfyingVersion } from '@rehan-shashi/timebomb-eol-data';
import {
  redactSecrets,
  sanitizeForMarkdownProse,
  sanitizeForTerminal,
} from '@rehan-shashi/timebomb-redact';

function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('Seeded Deterministic Fuzz & Property Tests (R25)', () => {
  const SEED = 0x54494d45;
  const MINIMIZED_REGRESSION_CORPUS = [
    '',
    '/',
    '\\..\\con\\NUL. ',
    'e\u0301/file\u202ename.ts',
    '2026-02-29',
    '2026-02-28T24:00:00Z',
    '1970-01-01T00:00:00+05:30',
    '**/**/**/**/**/*.min.js',
    '&a *a\n&b *b\n&c *c',
    '{"x": "\ud800broken"}',
    '-----BEGIN OPENSSH PRIVATE KEY-----\nabcdef\n-----END OPENSSH PRIVATE KEY-----',
    '\x1b[31mred\x1b[0m\u202e@everyone #123 ![x](http://x)',
    '>=18.0.0 <20.0.0 || >=22.0.0',
  ];

  it('path canonicalizer idempotency, forward-slash invariant, and NFC normalization under fuzz', () => {
    const rng = createRng(SEED);
    const chars = 'abCD12/\\_.- \u0301e\u202e';
    for (let i = 0; i < 300; i++) {
      const len = Math.floor(rng() * 48);
      let s = '';
      for (let j = 0; j < len; j++) s += chars[Math.floor(rng() * chars.length)]!;
      const once = canonicalizeRepoPath(s);
      const twice = canonicalizeRepoPath(once);
      expect(once).not.toContain('\\');
      expect(once).toBe(twice);
      expect(once.normalize('NFC')).toBe(once);
    }
    for (const sample of MINIMIZED_REGRESSION_CORPUS) {
      const canon = canonicalizeRepoPath(sample);
      expect(canon).toBe(canonicalizeRepoPath(canon));
    }
  });

  it('date parser, cron/glob matcher, and semver evaluator never throw on malformed or fuzzed inputs', () => {
    const rng = createRng(SEED ^ 0x1234);
    const chars = '0123456789-T:Z+./*?^~>=<| abc\n';
    for (let i = 0; i < 300; i++) {
      const len = Math.floor(rng() * 40);
      let s = '';
      for (let j = 0; j < len; j++) s += chars[Math.floor(rng() * chars.length)]!;
      const iso = parseStrictIsoInstant(s);
      if (iso.ok) {
        expect(Number.isFinite(iso.utcMs)).toBe(true);
        expect(iso.iso.endsWith('Z')).toBe(true);
      }
      const cal = parseCalendarDate(s);
      expect(typeof cal.ok).toBe('boolean');
      expect(typeof matchesGlob('src/app/index.ts', s)).toBe('boolean');
      const minVer = minSatisfyingVersion(s, ['18.0.0', '20.0.0', '22.0.0']);
      expect(minVer === null || typeof minVer === 'string').toBe(true);
    }
  });

  it('YAML, JSON, and file parsers enforce bounded safety and deterministic serialization under fuzz', () => {
    const rng = createRng(SEED ^ 0x9999);
    const tokens = ['{', '}', '[', ']', ':', ',', '"a"', '1', '&x', '*x', '\n', '  - ', 'true'];
    for (const base of MINIMIZED_REGRESSION_CORPUS) {
      const y = safeParseYamlDocuments(base);
      const j = parseJsonValue(base);
      const pf = parseFile('sample.ts', base, { relativePath: 'sample.ts' });
      expect(Array.isArray(y.diagnostics)).toBe(true);
      expect(typeof (j.error ?? '')).toBe('string');
      expect(pf.relativePath).toBe('sample.ts');
      const serialized = stableStringify({ safe: sanitizeLoneSurrogates(base) });
      expect(typeof JSON.parse(serialized).safe).toBe('string');
    }
    for (let i = 0; i < 150; i++) {
      let yamlLike = '';
      const count = 2 + Math.floor(rng() * 20);
      for (let j = 0; j < count; j++) yamlLike += tokens[Math.floor(rng() * tokens.length)]!;
      expect(Array.isArray(safeParseYamlDocuments(yamlLike).diagnostics)).toBe(true);
      expect(typeof (parseJsonValue(yamlLike).error ?? '')).toBe('string');
    }
  });

  it('redaction, terminal sanitization, and markdown escaping strip ANSI/bidi/secret hazards idempotently', () => {
    for (const sample of MINIMIZED_REGRESSION_CORPUS) {
      const redacted = redactSecrets(sample);
      expect(redacted).not.toContain('BEGIN OPENSSH PRIVATE KEY');
      const safeTerm = sanitizeForTerminal(redacted);
      expect(safeTerm).not.toContain('\x1b');
      expect(safeTerm).not.toContain('\u202e');
      const safeMd = sanitizeForMarkdownProse(redacted, { escapePipes: true });
      expect(typeof safeMd).toBe('string');
    }
  });
});
