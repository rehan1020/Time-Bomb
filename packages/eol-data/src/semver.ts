/**
 * In-repo, zero-dependency semver parser and range evaluator (R16).
 * Supports comparators (=, >, >=, <, <=), ^, ~, x-ranges (20, 20.x, *),
 * hyphen ranges (18.0.0 - 20.5.0), whitespace intersections, and || unions.
 */

export interface SemverVersion {
  major: number;
  minor: number;
  patch: number;
}

export function parseSemver(raw: string): SemverVersion | null {
  const cleaned = raw.trim().replace(/^v/i, '');
  const m = cleaned.match(
    /^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/,
  );
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: m[2] !== undefined ? Number(m[2]) : 0,
    patch: m[3] !== undefined ? Number(m[3]) : 0,
  };
}

export function compareSemver(a: SemverVersion, b: SemverVersion): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  return a.patch - b.patch;
}

interface ParsedPartial {
  major: number | null;
  minor: number | null;
  patch: number | null;
}

function parsePartial(token: string): ParsedPartial | null {
  const cleaned = token.trim().replace(/^v/i, '');
  if (cleaned === '*' || cleaned.toLowerCase() === 'x') {
    return { major: null, minor: null, patch: null };
  }
  const m = cleaned.match(/^(\d+|\*|x)(?:\.(\d+|\*|x))?(?:\.(\d+|\*|x))?/i);
  if (!m) return null;
  const parsePart = (p?: string) =>
    p === undefined || p === '*' || p.toLowerCase() === 'x' ? null : Number(p);
  return {
    major: parsePart(m[1]),
    minor: parsePart(m[2]),
    patch: parsePart(m[3]),
  };
}

interface Comparator {
  op: '=' | '>' | '>=' | '<' | '<=';
  ver: SemverVersion;
}

function expandTokenToComparators(rawToken: string): Comparator[] | null {
  const tok = rawToken.trim();
  if (!tok || tok === '*' || tok.toLowerCase() === 'x') {
    return [{ op: '>=', ver: { major: 0, minor: 0, patch: 0 } }];
  }

  // Caret ^
  if (tok.startsWith('^')) {
    const p = parsePartial(tok.slice(1));
    if (!p || p.major === null) return null;
    const min: SemverVersion = {
      major: p.major,
      minor: p.minor ?? 0,
      patch: p.patch ?? 0,
    };
    let max: SemverVersion;
    if (p.major > 0) {
      max = { major: p.major + 1, minor: 0, patch: 0 };
    } else if (p.minor !== null && p.minor > 0) {
      max = { major: 0, minor: p.minor + 1, patch: 0 };
    } else if (p.minor === null) {
      max = { major: 1, minor: 0, patch: 0 };
    } else if (p.patch !== null) {
      max = { major: 0, minor: 0, patch: p.patch + 1 };
    } else {
      max = { major: 0, minor: 1, patch: 0 };
    }
    return [
      { op: '>=', ver: min },
      { op: '<', ver: max },
    ];
  }

  // Tilde ~
  if (tok.startsWith('~')) {
    const p = parsePartial(tok.slice(1));
    if (!p || p.major === null) return null;
    const min: SemverVersion = {
      major: p.major,
      minor: p.minor ?? 0,
      patch: p.patch ?? 0,
    };
    const max: SemverVersion =
      p.minor === null
        ? { major: p.major + 1, minor: 0, patch: 0 }
        : { major: p.major, minor: p.minor + 1, patch: 0 };
    return [
      { op: '>=', ver: min },
      { op: '<', ver: max },
    ];
  }

  // Explicit comparator ops
  const opMatch = tok.match(/^(>=|<=|>|<|=)\s*(.+)$/);
  if (opMatch) {
    const op = opMatch[1] as Comparator['op'];
    const p = parsePartial(opMatch[2]!);
    if (!p || p.major === null) return null;
    if ((op === '<=' || op === '>') && (p.minor === null || p.patch === null)) {
      if (op === '<=') {
        const max =
          p.minor === null
            ? { major: p.major + 1, minor: 0, patch: 0 }
            : { major: p.major, minor: p.minor + 1, patch: 0 };
        return [{ op: '<', ver: max }];
      }
      const next =
        p.minor === null
          ? { major: p.major + 1, minor: 0, patch: 0 }
          : { major: p.major, minor: p.minor + 1, patch: 0 };
      return [{ op: '>=', ver: next }];
    }
    return [
      {
        op,
        ver: { major: p.major, minor: p.minor ?? 0, patch: p.patch ?? 0 },
      },
    ];
  }

  // Bare partial or x-range e.g. "20", "20.x", "20.11.0"
  const p = parsePartial(tok);
  if (!p) return null;
  if (p.major === null) {
    return [{ op: '>=', ver: { major: 0, minor: 0, patch: 0 } }];
  }
  if (p.minor === null) {
    return [
      { op: '>=', ver: { major: p.major, minor: 0, patch: 0 } },
      { op: '<', ver: { major: p.major + 1, minor: 0, patch: 0 } },
    ];
  }
  if (p.patch === null) {
    return [
      { op: '>=', ver: { major: p.major, minor: p.minor, patch: 0 } },
      { op: '<', ver: { major: p.major, minor: p.minor + 1, patch: 0 } },
    ];
  }
  return [{ op: '=', ver: { major: p.major, minor: p.minor, patch: p.patch } }];
}

function matchesComparatorSet(ver: SemverVersion, setStr: string): boolean {
  const trimmed = setStr.trim();
  if (!trimmed) return false;

  // Handle hyphen range: A - B (with spaces around -)
  const hyphenParts = trimmed.split(/\s+-\s+/);
  let tokens: string[];
  if (hyphenParts.length === 2) {
    tokens = [`>=${hyphenParts[0]!.trim()}`, `<=${hyphenParts[1]!.trim()}`];
  } else {
    tokens = trimmed.replace(/(>=|<=|>|<|=|\^|~)\s+/g, '$1').split(/\s+/);
  }

  for (const t of tokens) {
    const comps = expandTokenToComparators(t);
    if (!comps) return false;
    for (const c of comps) {
      const cmp = compareSemver(ver, c.ver);
      if (c.op === '=' && cmp !== 0) return false;
      if (c.op === '>' && cmp <= 0) return false;
      if (c.op === '>=' && cmp < 0) return false;
      if (c.op === '<' && cmp >= 0) return false;
      if (c.op === '<=' && cmp > 0) return false;
    }
  }
  return true;
}

export function satisfiesSemverRange(version: string, range: string): boolean {
  const ver = parseSemver(version);
  if (!ver) return false;
  const unionBranches = range.split('||');
  return unionBranches.some((branch) => matchesComparatorSet(ver, branch));
}

export function minSatisfyingVersion(range: string, candidates: string[]): string | null {
  const matching = candidates
    .map((raw) => ({ raw, parsed: parseSemver(raw) }))
    .filter((item): item is { raw: string; parsed: SemverVersion } => item.parsed !== null)
    .filter((item) => satisfiesSemverRange(item.raw, range))
    .sort((a, b) => compareSemver(a.parsed, b.parsed));
  return matching[0]?.raw ?? null;
}

export function isBoundedRange(range: string): boolean {
  // Returns true when every || branch explicitly declares an upper bound (<, <=, ^, ~, exact version, x-range, or hyphen)
  const branches = range.split('||');
  return branches.every((b) => {
    const t = b.trim();
    if (!t) return false;
    if (/(?:^|\s)[<^~]/.test(t) || /\s-\s/.test(t) || /^\s*=?\s*\d+(?:\.\d+|\.x|\.\*)?/.test(t)) {
      if (/^\s*>=/.test(t) && !/</.test(t)) return false;
      return true;
    }
    return false;
  });
}
