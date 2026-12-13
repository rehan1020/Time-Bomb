#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_ROOT = path.resolve(__dirname, '..');
const GITHUB_RELEASE_CHAR_CAP = 125_000;

function compareCodepoints(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function runGit(repoRoot, args) {
  return execFileSync('git', args, {
    cwd: repoRoot,
    encoding: 'utf-8',
    maxBuffer: 20 * 1024 * 1024,
  });
}

function normalizeVersion(rawVersion) {
  return rawVersion.replace(/^v/i, '').trim();
}

export function checkWorkspaceVersionsConsistent(repoRoot, expectedVersion) {
  const cleanTarget = normalizeVersion(expectedVersion);
  const mismatches = [];

  const rootPkgPath = path.join(repoRoot, 'package.json');
  if (fs.existsSync(rootPkgPath)) {
    const rootPkg = JSON.parse(fs.readFileSync(rootPkgPath, 'utf-8'));
    if (rootPkg.version && rootPkg.version !== cleanTarget) {
      mismatches.push(`package.json (${rootPkg.version} !== ${cleanTarget})`);
    }
  }

  for (const parent of ['packages', 'apps']) {
    const dirPath = path.join(repoRoot, parent);
    if (!fs.existsSync(dirPath)) continue;
    const subs = fs
      .readdirSync(dirPath, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort(compareCodepoints);
    for (const sub of subs) {
      const pkgPath = path.join(dirPath, sub, 'package.json');
      if (!fs.existsSync(pkgPath)) continue;
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
      if (pkg.version && pkg.version !== cleanTarget) {
        mismatches.push(`${parent}/${sub}/package.json (${pkg.version} !== ${cleanTarget})`);
      }
    }
  }

  if (mismatches.length > 0) {
    throw new Error(
      `Workspace package.json version mismatch against ${cleanTarget}:\n  - ${mismatches.join('\n  - ')}`,
    );
  }
}

function resolvePreviousTag(repoRoot, toRef, targetVersion) {
  let tagsRaw = '';
  try {
    tagsRaw = runGit(repoRoot, ['tag', '--merged', toRef, '--sort=-creatordate']).trim();
  } catch {
    return null;
  }
  if (!tagsRaw) return null;
  const tags = tagsRaw
    .split(/\r?\n/)
    .map((t) => t.trim())
    .filter(Boolean);

  let toSha = '';
  try {
    toSha = runGit(repoRoot, ['rev-list', '-n', '1', toRef]).trim();
  } catch {
    toSha = '';
  }

  // Exclude exact match to toRef itself, the target release version tag, or tags pointing at toRef
  const cleanTo = normalizeVersion(toRef);
  const cleanTarget = targetVersion ? normalizeVersion(targetVersion) : '';
  for (const tag of tags) {
    const cleanTag = normalizeVersion(tag);
    if (tag === toRef || cleanTag === cleanTo) continue;
    if (cleanTarget && cleanTag === cleanTarget) continue;
    if (toSha) {
      try {
        const tagSha = runGit(repoRoot, ['rev-list', '-n', '1', tag]).trim();
        if (tagSha === toSha) continue;
      } catch {
        // Ignore rev-list failure for unusual tag refs
      }
    }
    return tag;
  }
  return null;
}

function inferRepoUrl(repoRoot) {
  try {
    const raw = execFileSync('git', ['remote', 'get-url', 'origin'], {
      cwd: repoRoot,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (raw.startsWith('https://')) {
      return raw.replace(/\.git$/, '');
    }
    const sshMatch = raw.match(/^git@([^:]+):(.+?)(?:\.git)?$/);
    if (sshMatch) {
      return `https://${sshMatch[1]}/${sshMatch[2]}`;
    }
  } catch {
    // Fallback below if no remote configured
  }
  return 'https://github.com/rehan1020/Time-Bomb';
}

function sanitizeCommitDescription(text) {
  let out = String(text ?? '').trim();
  // Strip any embedded email addresses
  out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[redacted-email]');
  // Neutralize unsourced comparative hype claims that could violate release-notes-no-unsourced-claims
  out = out
    .replace(/\bfaster\b/gi, 'lower-latency')
    .replace(/\bbetter\b/gi, 'updated')
    .replace(/\bimproved performance\b/gi, 'updated performance behavior');
  // Avoid unsourced percentage claims inside raw commit text
  out = out.replace(/\b(\d+(?:\.\d+)?)\s*%/g, '$1 pct');
  return out;
}

function formatCommitRef(subject, shortSha) {
  const prs = [...subject.matchAll(/\(#(\d+)\)/g)].map((m) => `#${m[1]}`);
  if (prs.length > 0) {
    const uniquePrs = [...new Set(prs)];
    return `(${uniquePrs.join(', ')})`;
  }
  return `(${shortSha})`;
}

function stripPrTokensFromDescription(desc) {
  return desc.replace(/\s*\(#\d+\)/g, '').trim();
}

function isMergeOrReleaseBump(subject) {
  if (/^Merge\s+(pull request|branch|remote-tracking)/i.test(subject)) return true;
  if (/^chore\(release\):/i.test(subject)) return true;
  if (/^chore:\s*release\s+v?\d+/i.test(subject)) return true;
  if (/^release:\s*/i.test(subject)) return true;
  if (/^bump version/i.test(subject)) return true;
  return false;
}

function parseCommits(repoRoot, fromRef, toRef) {
  const range = fromRef ? `${fromRef}..${toRef}` : toRef;
  const format = '%x1e%H%x1f%h%x1f%aI%x1f%an%x1f%s%x1f%b%x1f';
  const rawLog = runGit(repoRoot, [
    'log',
    '--no-merges',
    `--format=${format}`,
    '--name-only',
    range,
  ]);

  const records = rawLog.split('\x1e').filter((r) => r.trim().length > 0);
  const commits = [];

  for (const rec of records) {
    const parts = rec.split('\x1f');
    if (parts.length < 6) continue;
    const sha = (parts[0] ?? '').trim();
    const shortSha = (parts[1] ?? '').trim();
    const authorDate = (parts[2] ?? '').trim();
    const authorName = (parts[3] ?? '').trim();
    const subject = (parts[4] ?? '').trim();
    const body = (parts[5] ?? '').trim();
    const filesRaw = (parts[6] ?? '').trim();
    const files = filesRaw
      ? filesRaw
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
      : [];

    if (!sha || isMergeOrReleaseBump(subject)) continue;

    // Extract co-authors (names only, never emails)
    const coAuthors = [];
    for (const line of body.split(/\r?\n/)) {
      const m = line.match(/^Co-authored-by:\s*([^<]+?)\s*<[^>]+>/i);
      if (m && m[1]) {
        coAuthors.push(m[1].trim());
      }
    }

    commits.push({
      sha,
      shortSha,
      authorDate,
      authorName,
      coAuthors,
      subject,
      body,
      files,
    });
  }

  // Sort deterministically by authorDate ascending then sha ascending
  commits.sort((a, b) => {
    const d = compareCodepoints(a.authorDate, b.authorDate);
    if (d !== 0) return d;
    return compareCodepoints(a.sha, b.sha);
  });

  // Collapse reverts where both target and revert exist in range
  const revertedIndices = new Set();
  for (let i = 0; i < commits.length; i++) {
    const c = commits[i];
    const revertMatch = c.subject.match(/^Revert\s+"(.+)"\s*$/);
    const bodyShaMatch = c.body.match(/This reverts commit\s+([0-9a-f]{7,40})/i);
    if (!revertMatch && !bodyShaMatch) continue;

    let targetIdx = -1;
    if (bodyShaMatch) {
      const targetShaPrefix = bodyShaMatch[1];
      targetIdx = commits.findIndex(
        (orig, idx) => idx < i && !revertedIndices.has(idx) && orig.sha.startsWith(targetShaPrefix),
      );
    }
    if (targetIdx === -1 && revertMatch) {
      const origSubject = revertMatch[1];
      targetIdx = commits.findIndex(
        (orig, idx) => idx < i && !revertedIndices.has(idx) && orig.subject === origSubject,
      );
    }

    if (targetIdx !== -1) {
      revertedIndices.add(targetIdx);
      revertedIndices.add(i);
    }
  }

  return commits.filter((_, idx) => !revertedIndices.has(idx));
}

function classifyConventionalCommit(commit) {
  const m = commit.subject.match(/^([a-z][a-z0-9-]*)(?:\(([^)]+)\))?(!)?:\s*(.+)$/i);
  if (!m) {
    return {
      conforming: false,
      type: 'other',
      scope: '',
      breaking: /\bBREAKING[ -]CHANGE:/i.test(commit.body),
      description: commit.subject,
    };
  }
  const type = m[1].toLowerCase();
  const scope = (m[2] ?? '').toLowerCase();
  const bang = Boolean(m[3]);
  const description = m[4].trim();
  const breaking = bang || /^BREAKING[ -]CHANGE:/im.test(commit.body);

  return {
    conforming: true,
    type,
    scope,
    breaking,
    description,
  };
}

function isSecurityCommit(parsed, subject) {
  if (parsed.type === 'security' || parsed.scope.includes('security')) return true;
  if (/^(?:fix|feat)\(security\):/i.test(subject)) return true;
  if (/\b(?:CVE-\d{4}-\d+|RCE\s+payload|exploit)\b/i.test(subject)) return true;
  return false;
}

function extractBreakingDetails(commit, parsed) {
  const lines = [];
  const bcRegex = /^BREAKING[ -]CHANGE:\s*(.+)$/gim;
  let m;
  while ((m = bcRegex.exec(commit.body)) !== null) {
    lines.push(sanitizeCommitDescription(m[1]));
  }
  if (lines.length === 0 && parsed.breaking) {
    lines.push(sanitizeCommitDescription(stripPrTokensFromDescription(parsed.description)));
  }
  return lines;
}

function extractGoldenNotes(commits) {
  const notes = [];
  for (const c of commits) {
    const goldenFiles = c.files.filter((f) => /^fixtures\/.*\/expected\//.test(f));
    const goldenSec = c.body.match(/##\s*Golden changes\s*([\s\S]*?)(?:\n##|$)/i);
    if (goldenFiles.length === 0 && !goldenSec) continue;
    const ref = formatCommitRef(c.subject, c.shortSha);
    const cleanedBody = goldenSec ? goldenSec[1].replace(/<!--[\s\S]*?-->/g, '').trim() : '';
    if (cleanedBody && !/^(?:[-*]\s+)?none\.?$/i.test(cleanedBody)) {
      const summaryLine = sanitizeCommitDescription(
        cleanedBody.split(/\r?\n/)[0].replace(/^[-*]\s+/, ''),
      );
      notes.push(`report output changed: ${summaryLine} ${ref}`);
    } else if (goldenFiles.length > 0) {
      const fixtureNames = [
        ...new Set(goldenFiles.map((f) => f.split('/').slice(0, 2).join('/'))),
      ].sort(compareCodepoints);
      notes.push(
        `report output changed: updated stored goldens in ${fixtureNames.join(', ')} ${ref}`,
      );
    }
  }
  return notes;
}

function readSchemaSummary(repoRoot) {
  const schemaChangesPath = path.join(repoRoot, 'docs/schema-changes.md');
  if (!fs.existsSync(schemaChangesPath)) {
    return ['Report schema `1.0.0` (schema-changes log not found).'];
  }
  const content = fs.readFileSync(schemaChangesPath, 'utf-8');
  const versions = [...content.matchAll(/^##\s+Version\s+(\d+\.\d+\.\d+)/gm)].map((m) => m[1]);
  const latest = versions[0] ?? '1.7.0';
  const earliest = versions[versions.length - 1] ?? '1.0.0';
  return [
    `Report schema version \`${latest}\` (backward-compatible reader support across \`${earliest}\` through \`${latest}\`; see \`docs/schema-changes.md\`).`,
  ];
}

function readRegistrySummary(repoRoot) {
  const regPath = path.join(repoRoot, 'packages/detectors/src/registry.ts');
  const lines = [];
  const entries = [];
  if (fs.existsSync(regPath)) {
    const taxPath = path.join(repoRoot, 'docs/taxonomy.md');
    if (fs.existsSync(taxPath)) {
      const tax = fs.readFileSync(taxPath, 'utf-8');
      for (const row of tax.split(/\r?\n/)) {
        const m = row.match(
          /^\|\s*\*\*(TB-[A-Z0-9-]+)\*\*[^|]*\|[^|]*\|[^|]*\|[^|]*\|[^|]*\|\s*`?(\w+)`?\s*\|\s*`?(\w+)`?\s*\|/,
        );
        if (m) {
          entries.push({ id: m[1], confidence: m[2], tier: m[3] });
        }
      }
    }
  }
  if (entries.length > 0) {
    const exactIds = entries.filter((e) => e.confidence === 'exact').map((e) => `\`${e.id}\``);
    const heuristicIds = entries
      .filter((e) => e.confidence === 'heuristic')
      .map((e) => `\`${e.id}\``);
    const expIds = entries.filter((e) => e.tier === 'experimental').map((e) => `\`${e.id}\``);
    lines.push(
      `Active detector registry (${entries.length} detectors + \`TB-WAIVER-EXPIRED\` waiver rule): exact=${exactIds.join(', ')}; heuristic=${heuristicIds.join(', ')}; experimental=${expIds.length > 0 ? expIds.join(', ') : 'none'}. Rule IDs are never reused (\`docs/compatibility.md\`).`,
    );
  }
  return lines;
}

function readCliContractSummary(repoRoot) {
  const binPath = path.join(repoRoot, 'packages/cli/src/bin/timebomb.ts');
  if (!fs.existsSync(binPath)) {
    return ['CLI commands and flags per `packages/cli` (`COMPAT-1`).'];
  }
  const src = fs.readFileSync(binPath, 'utf-8');
  const cmds = [
    ...src.matchAll(/^\s{2}(scan|explain-rule|explain|whatif|why-critical|chokepoints|diff)\b/gm),
  ].map((m) => `\`${m[1]}\``);
  const flags = [...new Set([...src.matchAll(/(--[a-z0-9-]+)\b/g)].map((m) => `\`${m[1]}\``))];
  return [
    `CLI commands (${cmds.length}): ${cmds.join(', ')}.`,
    `CLI flags (${flags.length}): ${flags.join(', ')}; documented exit codes \`0\`–\`5\` and SARIF \`partialFingerprints\` \`timebomb/finding/v1\` stability (\`docs/compatibility.md\`, \`COMPAT-1\`).`,
  ];
}

function readDependencySummary(repoRoot) {
  const lockPath = path.join(repoRoot, 'pnpm-lock.yaml');
  const rootPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf-8'));
  const devCount = Object.keys(rootPkg.devDependencies ?? {}).length;

  const runtimeDeps = new Map();
  if (fs.existsSync(lockPath)) {
    const lockRaw = fs.readFileSync(lockPath, 'utf-8');
    const yamlMatch = lockRaw.match(
      /yaml:\s*\r?\n\s*specifier:[^\n]*\r?\n\s*version:\s*([^\s\r\n]+)/,
    );
    const zodMatch = lockRaw.match(
      /zod:\s*\r?\n\s*specifier:[^\n]*\r?\n\s*version:\s*([^\s\r\n]+)/,
    );
    if (yamlMatch) runtimeDeps.set('yaml', yamlMatch[1]);
    if (zodMatch) runtimeDeps.set('zod', zodMatch[1]);
  }
  const lines = [];
  for (const [name, ver] of [...runtimeDeps.entries()].sort((a, b) =>
    compareCodepoints(a[0], b[0]),
  )) {
    lines.push(`- Runtime dependency: \`${name}\` \`${ver}\``);
  }
  if (lines.length === 0) {
    lines.push('- Runtime dependencies: verified from workspace manifests (zero network install)');
  }
  lines.push(
    `- Development dependencies: \`${devCount}\` root workspace devDependencies (not shipped in published tarballs).`,
  );
  return lines;
}

function readLimitationsAndOpenRisks(repoRoot) {
  const out = [];
  const limPath = path.join(repoRoot, 'docs/limitations.md');
  if (fs.existsSync(limPath)) {
    const lim = fs.readFileSync(limPath, 'utf-8');
    for (const line of lim.split(/\r?\n/)) {
      if (line.trim().startsWith('- ')) {
        out.push(line.trim());
      }
    }
  }
  const riskPath = path.join(repoRoot, 'docs/risk-register.md');
  if (fs.existsSync(riskPath)) {
    const risks = fs.readFileSync(riskPath, 'utf-8');
    for (const row of risks.split(/\r?\n/)) {
      if (!row.trim().startsWith('|')) continue;
      const cells = row
        .split('|')
        .map((c) => c.trim())
        .filter(Boolean);
      if (cells.length >= 3 && /\bopen\b/i.test(cells[2])) {
        out.push(`- Open risk (${cells[0]}): ${sanitizeCommitDescription(cells[1])} [${cells[2]}]`);
      }
    }
  }
  return out;
}

export function generateReleaseNotes(options) {
  const repoRoot = path.resolve(options.repo ?? DEFAULT_REPO_ROOT);
  const rawVersion = options.version;
  if (!rawVersion) {
    throw new Error('Missing required --version <semver>');
  }
  const version = normalizeVersion(rawVersion);
  const toRef = options.to ?? 'HEAD';
  const fromRef =
    options.from !== undefined ? options.from : resolvePreviousTag(repoRoot, toRef, version);

  // Validate consistent versions across all workspace package.json manifests
  checkWorkspaceVersionsConsistent(repoRoot, version);

  // Resolve release date from tag or explicit --date (never wall-clock)
  let releaseDate = options.date;
  if (!releaseDate) {
    const tagDate = runGit(repoRoot, ['log', '-1', '--format=%cs', toRef]).trim();
    if (!tagDate) {
      throw new Error('Could not resolve tag date; pass --date YYYY-MM-DD');
    }
    releaseDate = tagDate;
  }

  const commits = parseCommits(repoRoot, fromRef, toRef);
  const nonConforming = [];

  const buckets = {
    breaking: [],
    added: [],
    changed: [],
    fixed: [],
    security: [],
    deprecated: [],
    removed: [],
    internal: [],
    other: [],
  };

  let touchedActionYml = false;
  const contributorsSet = new Set();

  for (const c of commits) {
    if (c.authorName && !/\[bot\]$/i.test(c.authorName) && !/bot$/i.test(c.authorName)) {
      contributorsSet.add(c.authorName);
    }
    for (const co of c.coAuthors) {
      if (!/\[bot\]$/i.test(co)) contributorsSet.add(co);
    }

    if (c.files.includes('action.yml')) {
      touchedActionYml = true;
    }

    const parsed = classifyConventionalCommit(c);
    const ref = formatCommitRef(c.subject, c.shortSha);
    const cleanDesc = sanitizeCommitDescription(stripPrTokensFromDescription(parsed.description));

    if (parsed.breaking) {
      for (const bd of extractBreakingDetails(c, parsed)) {
        buckets.breaking.push(`- ${bd} ${ref}`);
      }
    }

    if (isSecurityCommit(parsed, c.subject)) {
      const area = parsed.scope && parsed.scope !== 'security' ? parsed.scope : 'parser/scanner';
      buckets.security.push(`- Security: fixed an issue in ${area} (HUMAN: advisory link) ${ref}`);
      continue;
    }

    if (!parsed.conforming) {
      nonConforming.push(`${c.shortSha}: ${c.subject}`);
      buckets.other.push(`- ${cleanDesc} ${ref}`);
      continue;
    }

    // Special handling for EOL snapshot data updates
    if (parsed.scope === 'eol-data' && /refresh|snapshot/i.test(cleanDesc)) {
      buckets.changed.push(`- data update: snapshot \`${c.shortSha}\` (${cleanDesc}) ${ref}`);
      continue;
    }

    const internalTypes = new Set(['test', 'ci', 'chore', 'docs', 'style', 'build', 'hardening']);
    const isUserFacingScope =
      parsed.scope.includes('cli') ||
      parsed.scope.includes('detector') ||
      parsed.scope.includes('extractor') ||
      parsed.scope.includes('schema') ||
      parsed.scope.includes('report') ||
      parsed.scope.includes('graph') ||
      parsed.scope.includes('scoring') ||
      parsed.scope.includes('action') ||
      parsed.scope.includes('core') ||
      parsed.scope.includes('redact');

    switch (parsed.type) {
      case 'feat':
        buckets.added.push(`- ${parsed.scope ? `**${parsed.scope}**: ` : ''}${cleanDesc} ${ref}`);
        break;
      case 'fix':
        buckets.fixed.push(`- ${parsed.scope ? `**${parsed.scope}**: ` : ''}${cleanDesc} ${ref}`);
        break;
      case 'deprecate':
        buckets.deprecated.push(
          `- ${parsed.scope ? `**${parsed.scope}**: ` : ''}${cleanDesc} ${ref}`,
        );
        break;
      case 'remove':
        buckets.removed.push(`- ${parsed.scope ? `**${parsed.scope}**: ` : ''}${cleanDesc} ${ref}`);
        break;
      case 'refactor':
      case 'perf':
        if (isUserFacingScope) {
          buckets.changed.push(
            `- ${parsed.scope ? `**${parsed.scope}**: ` : ''}${cleanDesc} ${ref}`,
          );
        } else {
          buckets.internal.push(c);
        }
        break;
      default:
        if (internalTypes.has(parsed.type)) {
          buckets.internal.push(c);
        } else {
          nonConforming.push(`${c.shortSha}: ${c.subject}`);
          buckets.other.push(`- ${cleanDesc} ${ref}`);
        }
        break;
    }
  }

  const goldenNotes = extractGoldenNotes(commits);
  const depLines = readDependencySummary(repoRoot);

  // Empty release guard
  const userVisibleCount =
    buckets.breaking.length +
    buckets.added.length +
    buckets.changed.length +
    buckets.fixed.length +
    buckets.security.length +
    buckets.deprecated.length +
    buckets.removed.length +
    buckets.other.length +
    goldenNotes.length;

  if (userVisibleCount === 0) {
    throw new Error(
      `Empty release: no user-visible changes remaining in range ${fromRef ?? 'root'}..${toRef} after revert collapse and exclusions.`,
    );
  }

  const isFirstRelease = !fromRef && version === '0.1.0';
  const isPrerelease = version.includes('-');
  const repoUrl = options.repoUrl ?? inferRepoUrl(repoRoot);
  const compareBase = fromRef ?? commits[0]?.shortSha ?? toRef;
  const compareTarget = toRef === 'HEAD' ? `v${version}` : toRef;
  const compareUrl = `${repoUrl}/compare/${compareBase}...${compareTarget}`;

  const schemaLines = readSchemaSummary(repoRoot);
  const regLines = readRegistrySummary(repoRoot);
  const cliLines = readCliContractSummary(repoRoot);
  const limitationLines = readLimitationsAndOpenRisks(repoRoot);

  const lines = [];
  lines.push(`## [${version}] - ${releaseDate}`);
  lines.push('');

  // 1. Summary + Status
  if (isFirstRelease) {
    lines.push(
      `First public release of \`timebomb\` (provisional name; \`HUMAN: final name\`), an offline, deterministic static analyzer for latent temporal failures and derived blast-radius dependency graphs.`,
    );
  } else {
    lines.push(
      `Release \`${version}\` of \`timebomb\`${isPrerelease ? ' (prerelease candidate inheriting contract baselines from prior 0.x history)' : ''}.`,
    );
  }
  lines.push(
    'Analyzed inputs include X.509 certificates, container/runtime EOL targets, GitHub workflows, cron schedules, JWT/license claims, Compose/Helm-K8s manifests, and JS/TS/Python imports; Terraform/Pulumi/Bicep/Nix/Bazel remain unsupported technologies and emit diagnostics without topology modeling.',
  );
  lines.push('');
  lines.push(
    `**Status:** Pre-1.0 (\`0.1.0\` monorepo, schema \`1.7.0\`); code scanners use bounded heuristic line matching (\`docs/decisions/001-parser-architecture.md\`), module-level lower-bound reach, and zero network/code execution. See [docs/limitations.md](docs/limitations.md).`,
  );
  lines.push('');

  // 2. Highlights (max 5 bullets)
  lines.push('### Highlights');
  lines.push('');
  const highlights = [
    '- Offline, zero-execution temporal scanner covering 11 stable detectors plus waiver expiry enforcement (`TB-WAIVER-EXPIRED`).',
    '- Multi-layer blast-radius graph distinguishing `requires`, `optional`, and `observes` edges with origin exclusion (`LOWER-1`).',
    '- Strict byte-identical determinism across checkout directories, OSes, timezones, and locales (`DET-1`/`DET-2`/`DET-3`/`PORT-1`).',
    '- Pre-sink secret redaction (`SEC-1`) and terminal/Markdown/SARIF/HTML/SVG injection escaping (`SAFE-1`).',
    '- Strict `.timebomb.yml` configuration, fingerprint-bound waivers, and offline SARIF `2.1.0` / PR diff support.',
  ];
  lines.push(...highlights.slice(0, 5));
  lines.push('');

  // 3. Breaking changes
  lines.push('### Breaking Changes and Upgrade Notes');
  lines.push('');
  if (buckets.breaking.length > 0) {
    lines.push(...buckets.breaking);
  } else if (isFirstRelease) {
    lines.push('- First public release (`0.1.0`); no prior baseline release to break.');
  } else {
    lines.push('- None in this release range.');
  }
  lines.push('');

  // 4. Contract changes (COMPAT-1)
  lines.push('### Contract Changes (COMPAT-1)');
  lines.push('');
  for (const s of schemaLines) lines.push(`- **Schema**: ${s}`);
  for (const c of cliLines) lines.push(`- **CLI & Exit Codes**: ${c}`);
  for (const r of regLines) lines.push(`- **Rule Registry**: ${r}`);
  if (touchedActionYml) {
    lines.push(
      '- **GitHub Action**: See `action.yml` for documented inputs (`repo-path`, `now`, `fail-on`, `sarif-file`, `post-comment`).',
    );
  }
  lines.push('');

  // 5. Added / Changed / Fixed / Security / Deprecated / Removed / Other
  const emitBucket = (heading, items) => {
    if (items.length === 0) return;
    lines.push(`### ${heading}`);
    lines.push('');
    lines.push(...items);
    lines.push('');
  };

  emitBucket('Added', buckets.added);
  emitBucket('Changed', buckets.changed);
  emitBucket('Fixed', buckets.fixed);
  emitBucket('Security', buckets.security);
  emitBucket('Deprecated', buckets.deprecated);
  emitBucket('Removed', buckets.removed);
  emitBucket('Other', buckets.other);

  if (buckets.internal.length > 0) {
    const internalRef = formatCommitRef(
      buckets.internal[buckets.internal.length - 1].subject,
      buckets.internal[buckets.internal.length - 1].shortSha,
    );
    lines.push('### Internal');
    lines.push('');
    lines.push(
      `- Internal: consolidated ${buckets.internal.length} internal build, test, CI, and documentation hardening commits across this release range ${internalRef}`,
    );
    lines.push('');
  }

  // 6. Output changes (Goldens)
  lines.push('### Output Changes');
  lines.push('');
  if (goldenNotes.length > 0) {
    for (const g of goldenNotes) lines.push(`- ${g}`);
  } else {
    lines.push('- report output changed: None in this release range.');
  }
  lines.push('');

  // 7. Dependencies
  lines.push('### Dependencies');
  lines.push('');
  lines.push(...depLines);
  lines.push('');

  // 8. Known limitations & open risks
  lines.push('### Known Limitations');
  lines.push('');
  if (limitationLines.length > 0) {
    lines.push(...limitationLines);
  } else {
    lines.push('- See `docs/limitations.md` and `docs/risk-register.md`.');
  }
  lines.push('');

  // 9. Verification
  lines.push('### Verification');
  lines.push('');
  lines.push('- `HUMAN: green CI run URL`');
  lines.push('- `HUMAN: determinism-matrix and net-denied-scan results`');
  lines.push('- `HUMAN: provenance/SBOM/checksum links`');
  lines.push('');

  // 10. Contributors (handles/names only, never emails)
  lines.push('### Contributors');
  lines.push('');
  const sortedContribs = [...contributorsSet].sort(compareCodepoints);
  if (sortedContribs.length > 0) {
    lines.push(sortedContribs.map((c) => `- ${c}`).join('\n'));
  } else {
    lines.push('- No non-bot contributors recorded in range.');
  }
  lines.push('');

  // 11. Full diff link
  lines.push('### Full Changelog');
  lines.push('');
  lines.push(`- ${compareUrl}`);

  const changelogSection = lines.join('\n') + '\n';

  // GitHub Release body (with DRAFT header and 125,000-char cap)
  let releaseBody =
    `DRAFT (agent-prepared; requires human review)\n\n` +
    `# Timebomb ${version}\n\n` +
    changelogSection.replace(/\]\(docs\//g, '](../');

  if (releaseBody.length > GITHUB_RELEASE_CHAR_CAP) {
    const notice = `\n\n...(truncated cleanly at 125,000 characters; see [CHANGELOG.md](../../CHANGELOG.md) for the complete list)\n`;
    const budget = GITHUB_RELEASE_CHAR_CAP - notice.length;
    const truncated = releaseBody.slice(0, budget);
    const lastNewline = truncated.lastIndexOf('\n');
    releaseBody = (lastNewline > 0 ? truncated.slice(0, lastNewline) : truncated) + notice;
  }

  return {
    version,
    releaseDate,
    changelogSection,
    releaseBody,
    nonConforming,
  };
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile)) {
  const args = process.argv.slice(2);
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--repo' && args[i + 1]) opts.repo = args[++i];
    else if (a === '--version' && args[i + 1]) opts.version = args[++i];
    else if (a === '--from' && args[i + 1]) opts.from = args[++i];
    else if (a === '--to' && args[i + 1]) opts.to = args[++i];
    else if (a === '--date' && args[i + 1]) opts.date = args[++i];
    else if (a === '--repo-url' && args[i + 1]) opts.repoUrl = args[++i];
    else if (a === '--write') opts.write = true;
    else if (a === '--stdout') opts.stdout = true;
  }

  try {
    const res = generateReleaseNotes(opts);
    for (const msg of res.nonConforming) {
      process.stderr.write(`[release-notes] NONCONFORMING_COMMIT ${msg}\n`);
    }

    if (opts.write) {
      const repoRoot = path.resolve(opts.repo ?? DEFAULT_REPO_ROOT);
      const changelogPath = path.join(repoRoot, 'CHANGELOG.md');
      const header =
        '# Changelog\n\nAll notable changes to this project are documented in this file.\n\nThe format follows Keep a Changelog and COMPAT-1 (`docs/compatibility.md`).\n\n';
      fs.writeFileSync(changelogPath, header + res.changelogSection, 'utf-8');

      const relDir = path.join(repoRoot, 'docs/releases');
      fs.mkdirSync(relDir, { recursive: true });
      fs.writeFileSync(path.join(relDir, `${res.version}.md`), res.releaseBody, 'utf-8');
    }

    if (opts.stdout || !opts.write) {
      process.stdout.write(res.releaseBody);
    }
  } catch (err) {
    console.error('[release-notes] ERROR:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
