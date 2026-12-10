import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runPipeline } from '../../packages/cli/dist/pipeline.js';
import { compareCodepoints, stableStringify } from '../../packages/schema/dist/index.js';
import { redactReport } from '../../packages/redact/dist/index.js';

export function loadOptOutList(optOutFilePath) {
  if (!fs.existsSync(optOutFilePath)) return [];
  const content = fs.readFileSync(optOutFilePath, 'utf-8');
  return content
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
}

export function isOptedOut(repoName, optOutPatterns) {
  for (const pattern of optOutPatterns) {
    if (pattern.endsWith('/*')) {
      const prefix = pattern.slice(0, -2);
      if (repoName.startsWith(prefix)) return true;
    } else if (pattern === repoName) {
      return true;
    }
  }
  return false;
}

export function escapeCsvField(val) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

export async function runPilotScan(options) {
  const clonesDir = options.clonesDir;
  if (
    clonesDir.startsWith('http:') ||
    clonesDir.startsWith('https:') ||
    clonesDir.startsWith('git@') ||
    clonesDir.startsWith('ssh:') ||
    clonesDir.startsWith('ftp:')
  ) {
    throw new Error(
      `Zero-network violation: clones directory must be a local path, got remote URL: ${clonesDir}`,
    );
  }

  const resolvedClonesDir = path.resolve(clonesDir);
  const outDir = path.resolve(options.outDir);
  const now = options.now;
  const optOutFile =
    options.optOutFile ??
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../opt-out.txt');

  if (!fs.existsSync(resolvedClonesDir)) {
    throw new Error(`Clones directory does not exist: ${resolvedClonesDir}`);
  }

  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  const optOutList = loadOptOutList(optOutFile);

  const entries = fs.readdirSync(resolvedClonesDir, { withFileTypes: true });
  const subdirs = entries
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort(compareCodepoints);

  const labelsHeader = [
    'repo',
    'detector',
    'file',
    'startLine',
    'endLine',
    'findingId',
    'env',
    'label',
    'notes',
  ];

  const skippedHeader = ['repo', 'reason', 'details'];

  const labelRows = [];
  const skippedRows = [];

  for (const repoName of subdirs) {
    const repoPath = path.join(resolvedClonesDir, repoName);

    // Refuses to run if any cloned repo has a .timebomb-pilot-opt-out file
    const localOptOut =
      fs.existsSync(path.join(repoPath, '.timebomb-pilot-opt-out')) ||
      fs.existsSync(path.join(repoPath, '.timebomb-opt-out')) ||
      fs.existsSync(path.join(repoPath, 'opt-out.txt'));

    if (localOptOut || isOptedOut(repoName, optOutList)) {
      skippedRows.push([
        repoName,
        'opted_out',
        '.timebomb-pilot-opt-out present or listed in opt-out list',
      ]);
      continue;
    }

    try {
      const result = await runPipeline({
        repoPath,
        now,
      });

      const redacted = redactReport(result.report);
      // Write per-repo report JSON
      const reportJsonPath = path.join(outDir, `${repoName}.report.json`);
      fs.writeFileSync(reportJsonPath, stableStringify(redacted, 2) + '\n', 'utf-8');

      for (const finding of redacted.findings) {
        const ev = finding.evidence[0];
        const file = ev?.file ?? '';
        const startLine = ev?.startLine ?? 1;
        const endLine = ev?.endLine ?? startLine;

        labelRows.push({
          repo: repoName,
          detector: finding.detectorId,
          file,
          startLine,
          endLine,
          findingId: finding.id,
          env: finding.env ?? '',
          label: '',
          notes: '',
        });
      }
    } catch (err) {
      skippedRows.push([repoName, 'failed', err?.message ?? String(err)]);
    }
  }

  // Deterministic sorting: by repo codepoint, then file, then startLine, then findingId
  labelRows.sort((a, b) => {
    const c0 = compareCodepoints(a.repo, b.repo);
    if (c0 !== 0) return c0;
    const c1 = compareCodepoints(a.file, b.file);
    if (c1 !== 0) return c1;
    const c2 = a.startLine - b.startLine;
    if (c2 !== 0) return c2;
    return compareCodepoints(a.findingId, b.findingId);
  });

  skippedRows.sort((a, b) => compareCodepoints(a[0], b[0]));

  // Write labels.csv
  const labelsCsv =
    [
      labelsHeader.join(','),
      ...labelRows.map((r) =>
        [
          r.repo,
          r.detector,
          r.file,
          String(r.startLine),
          String(r.endLine),
          r.findingId,
          r.env,
          r.label,
          r.notes,
        ]
          .map(escapeCsvField)
          .join(','),
      ),
    ].join('\n') + '\n';
  fs.writeFileSync(path.join(outDir, 'labels.csv'), labelsCsv, 'utf-8');

  // Write skipped.csv
  const skippedCsv =
    [skippedHeader.join(','), ...skippedRows.map((r) => r.map(escapeCsvField).join(','))].join(
      '\n',
    ) + '\n';
  fs.writeFileSync(path.join(outDir, 'skipped.csv'), skippedCsv, 'utf-8');

  return {
    scannedRepos: subdirs.length - skippedRows.length,
    skippedRepos: skippedRows.length,
    totalFindings: labelRows.length,
    labelsCsvPath: path.join(outDir, 'labels.csv'),
    skippedCsvPath: path.join(outDir, 'skipped.csv'),
  };
}

async function main() {
  const args = process.argv.slice(2);
  let clonesDir = '';
  let now = '2026-12-10T00:00:00.000Z';
  let outDir = 'pilot-out';

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--now' && args[i + 1]) {
      now = args[++i];
    } else if (args[i] === '--out' && args[i + 1]) {
      outDir = args[++i];
    } else if (!args[i].startsWith('-') && !clonesDir) {
      clonesDir = args[i];
    }
  }

  if (!clonesDir) {
    console.error('Usage: pnpm pilot:scan <clones-dir> [--now <iso>] [--out <out-dir>]');
    process.exit(1);
  }

  try {
    const summary = await runPilotScan({ clonesDir, now, outDir });
    console.log(
      `[pilot:scan] Completed: ${summary.scannedRepos} repos scanned, ${summary.skippedRepos} skipped, ${summary.totalFindings} findings written to ${summary.labelsCsvPath}`,
    );
  } catch (err) {
    console.error('[pilot:scan] Error:', err);
    process.exit(1);
  }
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile)) {
  main();
}
