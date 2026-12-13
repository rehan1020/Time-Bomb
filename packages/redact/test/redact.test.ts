import { describe, it, expect } from 'vitest';
import {
  redactSecrets,
  neutralizeBidiAndZeroWidth,
  sanitizeForTerminal,
  sanitizeForMarkdownProse,
  formatSafeMarkdownFence,
  capPrComment,
  escapeXmlSafe,
  capSnippet,
} from '../src/index.js';

describe('@rehan-shashi/timebomb-redact unit tests', () => {
  it('redacts private keys, tokens, and secrets', () => {
    const fakeKey = `-----BEGIN RSA PRIVATE KEY-----\nSECRET_BODY\n-----END RSA PRIVATE KEY-----`;
    expect(redactSecrets(fakeKey)).toBe('[REDACTED:PRIVATE_KEY]');
    expect(redactSecrets('ghp_' + '1234567890abcdef1234')).toBe('[REDACTED:GITHUB_TOKEN]');
    expect(redactSecrets('AKIA' + '1234567890ABCDEF')).toBe('[REDACTED:AWS_KEY]');
    expect(redactSecrets('password="my-secret-value"')).toBe('password="[REDACTED:SECRET]"');
  });

  it('neutralizes bidi and terminal control chars', () => {
    expect(neutralizeBidiAndZeroWidth('a\u202eb')).toBe('a\\u202eb');
    expect(sanitizeForTerminal('x\x1b[31my\x07\r')).toBe('x\\x1b[31my\\x07\\r');
  });

  it('neutralizes markdown injection and caps comments', () => {
    const md = sanitizeForMarkdownProse('@org/team #12 ![img](https://x) <script>a</script>');
    expect(md).toContain('\\@org/team');
    expect(md).toContain('\\#12');
    expect(md).toContain('\\![img\\]');
    expect(md).toContain('&lt;script&gt;');
    const fenced = formatSafeMarkdownFence('````code````');
    expect(fenced[0]?.trim()).toBe('`````');
    expect(capPrComment('a'.repeat(70000)).length).toBeLessThanOrEqual(65536);
  });

  it('escapes XML and caps snippets', () => {
    expect(escapeXmlSafe('<a & "b">')).toBe('&lt;a &amp; &quot;b&quot;&gt;');
    expect(capSnippet('z'.repeat(300), 200).length).toBeLessThanOrEqual(200);
  });
});
