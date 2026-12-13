import {
  Report,
  TimebombGraph,
  sanitizeLoneSurrogates,
  stableStringify,
} from '@rehan-shashi/timebomb-schema';

export const DEFAULT_SNIPPET_CAP = 200;
export const GITHUB_PR_COMMENT_LIMIT = 65536;

/**
 * Replaces secret material (private keys, JWTs, vendor API tokens, high-entropy assignments,
 * license keys) with deterministic `[REDACTED:<kind>]` placeholders (SEC-1).
 */
export function redactSecrets(input: string): string {
  if (!input) return input;
  let out = input;

  // 1. Complete PEM/OpenSSH private key blocks (and truncated partial headers)
  out = out.replace(
    /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g,
    '[REDACTED:PRIVATE_KEY]',
  );

  // 2. JWT tokens (header.payload.signature)
  out = out.replace(
    /\beyJ[A-Za-z0-9_-]{4,}\.eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\b/g,
    '[REDACTED:JWT]',
  );

  // 3. GitHub tokens (classic PATs, OAuth, App tokens, fine-grained PATs)
  out = out.replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{16,}\b/g, '[REDACTED:GITHUB_TOKEN]');
  out = out.replace(/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[REDACTED:GITHUB_TOKEN]');

  // 4. AWS access keys (20+ chars starting with AKIA/ASIA/AROA/AIDA)
  out = out.replace(/\b(?:AKIA|ASIA|AROA|AIDA)[A-Z0-9]{16,32}\b/g, '[REDACTED:AWS_KEY]');

  // 5. Slack tokens
  out = out.replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, '[REDACTED:SLACK_TOKEN]');

  // 6. Stripe live/test secret/restricted keys
  out = out.replace(/\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{12,}\b/g, '[REDACTED:STRIPE_KEY]');

  // 7. Google / GCP API keys
  out = out.replace(/\bAIza[0-9A-Za-z_-]{30,}\b/g, '[REDACTED:GCP_KEY]');

  // 8. License keys, secret/token/password/credential field assignments
  out = out.replace(
    /(\b(?:license_?[Kk]ey|api_?[Kk]ey|api_?[Ss]ecret|client_?[Ss]ecret|auth_?[Tt]oken|access_?[Tt]oken|secret_?[Kk]ey|private_?[Kk]ey|password|passwd|bearer_?[Tt]oken)\s*[:=]\s*['"])([^'"\r\n]{6,})(['"])/g,
    '$1[REDACTED:SECRET]$3',
  );

  return out;
}

/**
 * Neutralizes Unicode Bidirectional (Bidi) override/isolate characters (Trojan Source)
 * and zero-width characters with visible escape codes.
 */
export function neutralizeBidiAndZeroWidth(input: string): string {
  if (!input) return input;
  let out = '';
  let changed = false;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069) ||
      code === 0x200e ||
      code === 0x200f ||
      code === 0x061c ||
      (code >= 0x200b && code <= 0x200d) ||
      code === 0xfeff ||
      code === 0x2060
    ) {
      out += `\\u${code.toString(16).padStart(4, '0')}`;
      changed = true;
    } else {
      out += input[i]!;
    }
  }
  return changed ? out : input;
}

/**
 * Replaces C0/C1 control characters and ANSI CSI/OSC sequences with visible escapes
 * so terminal output cannot be forged or overwritten (SAFE-1).
 */
export function escapeControlChars(
  input: string,
  options?: { preserveNewlines?: boolean },
): string {
  const preserveNewlines = options?.preserveNewlines ?? false;
  let out = '';
  let changed = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    const code = input.charCodeAt(i);
    if (preserveNewlines && ch === '\n') {
      out += '\n';
    } else if (ch === '\n') {
      out += '\\n';
      changed = true;
    } else if (ch === '\r') {
      out += '\\r';
      changed = true;
    } else if (ch === '\t') {
      out += preserveNewlines ? '  ' : '\\t';
      if (!preserveNewlines) changed = true;
    } else if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      out += `\\x${code.toString(16).padStart(2, '0')}`;
      changed = true;
    } else {
      out += ch;
    }
  }
  return changed ? out : input;
}

/**
 * Sanitizes arbitrary repository-derived strings for safe terminal display.
 */
export function sanitizeForTerminal(
  input: string,
  options?: { preserveNewlines?: boolean },
): string {
  if (typeof input !== 'string') return '';
  const redacted = redactSecrets(sanitizeLoneSurrogates(input));
  const noBidi = neutralizeBidiAndZeroWidth(redacted);
  return escapeControlChars(noBidi, options);
}

/**
 * Caps a snippet deterministically and applies redaction & sanitization.
 */
export function capSnippet(snippet: string, maxChars = DEFAULT_SNIPPET_CAP): string {
  const clean = sanitizeForTerminal(snippet, { preserveNewlines: true });
  if (clean.length <= maxChars) {
    return clean;
  }
  const suffix = ' ...[truncated]';
  if (maxChars <= suffix.length) {
    return clean.slice(0, maxChars);
  }
  return clean.slice(0, maxChars - suffix.length) + suffix;
}

/**
 * Sanitizes repository-derived prose for Markdown / GitHub PR comments:
 * - Redacts secrets, neutralizes bidi & control characters
 * - Escapes HTML tags (`<`, `>`)
 * - Escapes `@mentions` and `#123` GitHub auto-links
 * - Neutralizes markdown image pixels `![alt](url)` and untrusted links `[text](url)`
 */
export function sanitizeForMarkdownProse(
  input: string,
  options?: { escapePipes?: boolean },
): string {
  let out = sanitizeForTerminal(input, { preserveNewlines: false });
  // Escape HTML angle brackets
  out = out.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // Neutralize image / link reference injection
  out = out.replace(/!\[/g, '\\![');
  out = out.replace(/\]\(/g, '\\](');
  out = out.replace(/^\[([^\]]+)\]:/gm, '\\[$1]:');
  // Escape @mentions (e.g. @org/team, @user)
  out = out.replace(/@([A-Za-z0-9_/-]+)/g, '\\@$1');
  // Escape #123 and owner/repo#123 issue auto-links
  out = out.replace(/(^|[\s([,/A-Za-z0-9_-])#(\d+\b)/g, '$1\\#$2');
  if (options?.escapePipes) {
    out = out.replace(/\|/g, '\\|');
  }
  return out;
}

/**
 * Wraps untrusted snippet content inside a markdown code fence strictly longer than
 * any backtick run present inside the snippet, safely indented for list items.
 */
export function formatSafeMarkdownFence(snippet: string, indent = '    '): string[] {
  const clean = sanitizeForTerminal(snippet, { preserveNewlines: true });
  // Also neutralize @mentions and #123 and HTML inside code text if consumers render raw text
  let maxRun = 0;
  let curRun = 0;
  for (let i = 0; i < clean.length; i++) {
    if (clean[i] === '`') {
      curRun++;
      if (curRun > maxRun) maxRun = curRun;
    } else {
      curRun = 0;
    }
  }
  const fence = '`'.repeat(Math.max(3, maxRun + 1));
  const lines = [`${indent}${fence}`];
  for (const sLine of clean.split(/\r\n|\r|\n/)) {
    lines.push(`${indent}${sLine}`);
  }
  lines.push(`${indent}${fence}`);
  return lines;
}

/**
 * Caps a GitHub PR comment at 65,536 chars with a clear truncation notice (SAFE-1).
 */
export function capPrComment(
  body: string,
  maxChars = GITHUB_PR_COMMENT_LIMIT,
  artifactNotice = '\n\n---\n*[Comment truncated at GitHub 65,536-char limit; inspect uploaded SARIF/Markdown workflow artifact for full results.]*',
): string {
  if (body.length <= maxChars) return body;
  const budget = Math.max(0, maxChars - artifactNotice.length);
  return body.slice(0, budget) + artifactNotice;
}

/**
 * Escapes arbitrary strings for safe XML / SVG / HTML attribute & text nodes,
 * stripping/escaping control chars and neutralizing secrets & bidi chars.
 */
export function escapeXmlSafe(input: string): string {
  const clean = sanitizeForTerminal(input, { preserveNewlines: false });
  return clean
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Percent-encodes a repository-relative path for SARIF `artifactLocation.uri`.
 */
export function encodeSarifUri(filePath: string): string {
  const clean = neutralizeBidiAndZeroWidth(sanitizeLoneSurrogates(filePath))
    .replace(/\\/g, '/')
    .replace(/^\.\//, '');
  return clean
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function redactFindingEntry(f: Report['findings'][number], snippetMaxChars: number) {
  return {
    ...f,
    evidence: f.evidence.map((ev) => ({
      ...ev,
      file: sanitizeForTerminal(ev.file ?? ''),
      startLine: Math.max(1, Math.trunc(ev.startLine || 1)),
      endLine: Math.max(Math.max(1, Math.trunc(ev.startLine || 1)), Math.trunc(ev.endLine || 1)),
      snippet: ev.snippet !== undefined ? capSnippet(ev.snippet, snippetMaxChars) : undefined,
      message: ev.message !== undefined ? sanitizeForTerminal(ev.message) : undefined,
    })),
    suppression: f.suppression
      ? {
          ...f.suppression,
          reason: sanitizeForTerminal(f.suppression.reason),
          owner: f.suppression.owner ? sanitizeForTerminal(f.suppression.owner) : undefined,
          sourceFile: f.suppression.sourceFile
            ? sanitizeForTerminal(f.suppression.sourceFile)
            : undefined,
        }
      : undefined,
    remediation: {
      ...f.remediation,
      suggestion: sanitizeForTerminal(f.remediation?.suggestion ?? ''),
    },
  };
}

/**
 * Applies redaction and sanitization across all fields of a Report (SEC-1, SAFE-1).
 */
export function redactReport(report: Report, snippetMaxChars = DEFAULT_SNIPPET_CAP): Report {
  return {
    ...report,
    repoRef: sanitizeForTerminal(report.repoRef),
    findings: report.findings.map((f) => redactFindingEntry(f, snippetMaxChars)),
    suppressedFindings: report.suppressedFindings?.map((f) =>
      redactFindingEntry(f, snippetMaxChars),
    ),
    beyondHorizonFindings: report.beyondHorizonFindings?.map((f) =>
      redactFindingEntry(f, snippetMaxChars),
    ),
    chokepoints: report.chokepoints.map((cp) => ({
      ...cp,
      label: sanitizeForTerminal(cp.label),
    })),
    diagnostics: report.diagnostics?.map((d) => ({
      ...d,
      message: sanitizeForTerminal(d.message),
      file: d.file !== undefined ? sanitizeForTerminal(d.file) : undefined,
    })),
  };
}

/**
 * Applies redaction and sanitization across all fields of a serialized TimebombGraph.
 */
export function redactGraph(graph: TimebombGraph): TimebombGraph {
  return {
    ...graph,
    nodes: graph.nodes.map((n) => ({
      ...n,
      label: sanitizeForTerminal(n.label),
      location: {
        ...n.location,
        file: sanitizeForTerminal(n.location.file),
      },
      meta: n.meta
        ? (JSON.parse(redactSecrets(stableStringify(n.meta))) as Record<string, unknown>)
        : undefined,
    })),
    edges: graph.edges.map((e) => ({
      ...e,
      evidence: {
        ...e.evidence,
        file: sanitizeForTerminal(e.evidence.file),
        snippetRef:
          e.evidence.snippetRef !== undefined ? capSnippet(e.evidence.snippetRef) : undefined,
        description:
          e.evidence.description !== undefined
            ? sanitizeForTerminal(e.evidence.description)
            : undefined,
      },
    })),
  };
}
