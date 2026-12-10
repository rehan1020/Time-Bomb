import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { compareCodepoints } from '../../packages/schema/dist/index.js';

export const EXACT_DETECTORS = new Set([
  'TB-CERT-001',
  'TB-TODO-001',
  'TB-EOL-001',
  'TB-CRON-001',
  'TB-GHA-001',
]);

export function parseCsv(content) {
  const rows = [];
  let currentRow = [];
  let currentField = '';
  let insideQuotes = false;

  for (let i = 0; i < content.length; i++) {
    const char = content[i];
    const nextChar = content[i + 1];

    if (char === '"') {
      if (insideQuotes && nextChar === '"') {
        currentField += '"';
        i++;
      } else {
        insideQuotes = !insideQuotes;
      }
    } else if (char === ',' && !insideQuotes) {
      currentRow.push(currentField);
      currentField = '';
    } else if ((char === '\r' || char === '\n') && !insideQuotes) {
      if (char === '\r' && nextChar === '\n') {
        i++;
      }
      currentRow.push(currentField);
      currentField = '';
      if (currentRow.length > 1 || (currentRow.length === 1 && currentRow[0] !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
    } else {
      currentField += char;
    }
  }

  if (currentField !== '' || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows;
}

export function anonymizeRepo(repo) {
  const hash = crypto.createHash('sha256').update(repo).digest('hex').slice(0, 10);
  return `repo-${hash}`;
}

export function anonymizeFilePath(filePath) {
  const basename = path.basename(filePath);
  return `.../${basename}`;
}

export function formatPercent(numerator, denominator) {
  if (denominator === 0) return '0.0%';
  return `${((numerator / denominator) * 100).toFixed(1)}%`;
}

/**
 * Wilson 95% confidence interval for binomial precision (p = successes / total).
 */
export function computeWilsonInterval(successes, total, z = 1.96) {
  if (total <= 0) return { low: 0, high: 0 };
  const p = successes / total;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = p + z2 / (2 * total);
  const margin = z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total);
  return {
    low: Math.max(0, (center - margin) / denom),
    high: Math.min(1, (center + margin) / denom),
  };
}

/**
 * Computes inter-annotator Cohen's kappa across paired categorical labels.
 */
export function computeCohensKappa(labelsA, labelsB) {
  const n = Math.min(labelsA.length, labelsB.length);
  if (n === 0) return 0;
  const countsA = new Map();
  const countsB = new Map();
  let agree = 0;

  for (let i = 0; i < n; i++) {
    const a = String(labelsA[i]).trim().toUpperCase();
    const b = String(labelsB[i]).trim().toUpperCase();
    if (a === b) agree++;
    countsA.set(a, (countsA.get(a) ?? 0) + 1);
    countsB.set(b, (countsB.get(b) ?? 0) + 1);
  }

  const po = agree / n;
  const categories = new Set([...countsA.keys(), ...countsB.keys()]);
  let pe = 0;
  for (const cat of categories) {
    pe += ((countsA.get(cat) ?? 0) / n) * ((countsB.get(cat) ?? 0) / n);
  }
  if (1 - pe === 0) return 1;
  return (po - pe) / (1 - pe);
}

/**
 * Extended summary including Wilson 95% intervals and n < 30 "insufficient data" gating.
 */
export function summarizeLabelsWithStats(options) {
  const base = summarizeLabels(options);
  const rawRows = parseCsv(options.labelsCsvContent);
  const header = rawRows[0] ?? [];
  const colIdx = {};
  for (let i = 0; i < header.length; i++) colIdx[header[i].trim()] = i;
  const byDetector = new Map();

  for (let r = 1; r < rawRows.length; r++) {
    const row = rawRows[r];
    const det = (row[colIdx.detector] ?? '').trim();
    const lbl = (row[colIdx.label] ?? '').trim().toUpperCase();
    if (!det || !lbl || lbl === 'UNSURE') continue;
    const entry = byDetector.get(det) ?? { tp: 0, denom: 0 };
    if (lbl === 'TP') {
      entry.tp++;
      entry.denom++;
    } else if (lbl === 'TP-TEST-ONLY' || lbl === 'FP') {
      entry.denom++;
    }
    byDetector.set(det, entry);
  }

  const extra = ['', '## Statistical Confidence (Wilson 95% CI, n >= 30 threshold)', ''];
  for (const det of Array.from(byDetector.keys()).sort(compareCodepoints)) {
    const st = byDetector.get(det);
    const ci = computeWilsonInterval(st.tp, st.denom);
    const sampleNote = st.denom < 30 ? 'insufficient data (n<30)' : 'sufficient sample';
    extra.push(
      `- \`${det}\`: strict=${formatPercent(st.tp, st.denom)} (${st.tp}/${st.denom}), 95% CI [${(ci.low * 100).toFixed(1)}%, ${(ci.high * 100).toFixed(1)}%] — ${sampleNote}`,
    );
  }
  return base + extra.join('\n') + '\n';
}

export function summarizeLabels(options) {
  const { labelsCsvContent, labelsDir = '', anonymize = false } = options;

  const rawRows = parseCsv(labelsCsvContent);
  if (rawRows.length === 0) {
    throw new Error('CSV is empty');
  }

  const header = rawRows[0];
  const colIndex = {};
  for (let i = 0; i < header.length; i++) {
    colIndex[header[i].trim()] = i;
  }

  const requiredCols = ['repo', 'detector', 'findingId', 'label'];
  for (const col of requiredCols) {
    if (colIndex[col] === undefined) {
      throw new Error(`Missing required CSV column: ${col}`);
    }
  }

  const validLabels = new Set(['TP', 'TP-TEST-ONLY', 'FP', 'UNSURE']);
  const invalidRows = [];
  const labeledRows = [];

  for (let rowIndex = 1; rowIndex < rawRows.length; rowIndex++) {
    const row = rawRows[rowIndex];
    const rowNum = rowIndex + 1; // 1-based line number in CSV
    const labelRaw = (row[colIndex.label] ?? '').trim();
    if (labelRaw === '') continue; // skip unlabelled rows

    const labelUpper = labelRaw.toUpperCase();
    let normalizedLabel = '';
    if (labelUpper === 'TP') normalizedLabel = 'TP';
    else if (labelUpper === 'TP-TEST-ONLY') normalizedLabel = 'TP-test-only';
    else if (labelUpper === 'FP') normalizedLabel = 'FP';
    else if (labelUpper === 'UNSURE') normalizedLabel = 'UNSURE';
    else {
      invalidRows.push({ rowNum, label: labelRaw });
      continue;
    }

    const repo = (row[colIndex.repo] ?? '').trim();
    const detector = (row[colIndex.detector] ?? '').trim();
    const file = colIndex.file !== undefined ? (row[colIndex.file] ?? '').trim() : '';
    const startLine =
      colIndex.startLine !== undefined ? parseInt(row[colIndex.startLine], 10) || 1 : 1;
    const endLine =
      colIndex.endLine !== undefined ? parseInt(row[colIndex.endLine], 10) || startLine : startLine;
    const findingId = (row[colIndex.findingId] ?? '').trim();
    const notes = colIndex.notes !== undefined ? (row[colIndex.notes] ?? '').trim() : '';

    labeledRows.push({
      rowNum,
      repo: anonymize ? anonymizeRepo(repo) : repo,
      detector,
      file: anonymize ? anonymizeFilePath(file) : file,
      startLine,
      endLine,
      findingId,
      label: normalizedLabel,
      notes,
    });
  }

  if (invalidRows.length > 0) {
    const errorDetails = invalidRows.map((r) => `  Row ${r.rowNum}: "${r.label}"`).join('\n');
    throw new Error(
      `Invalid labels found. Allowed values are TP, TP-test-only, FP, UNSURE:\n${errorDetails}`,
    );
  }

  // Load report JSONs if directory provided and exists
  const reportCache = new Map();
  function getFinding(repo, findingId) {
    if (!labelsDir || !fs.existsSync(labelsDir)) return null;
    let report = reportCache.get(repo);
    if (report === undefined) {
      const reportPath = path.join(labelsDir, `${repo}.report.json`);
      if (fs.existsSync(reportPath)) {
        try {
          report = JSON.parse(fs.readFileSync(reportPath, 'utf-8'));
        } catch {
          report = null;
        }
      } else {
        report = null;
      }
      reportCache.set(repo, report);
    }
    return report?.findings?.find((f) => f.id === findingId) ?? null;
  }

  // Group by detector
  const detectorStats = new Map();
  const fpPatterns = new Map();

  let overallTP = 0;
  let overallTPTestOnly = 0;
  let overallFP = 0;
  let overallUNSURE = 0;

  const tierStats = {
    exact: { n: 0, tp: 0, tpTestOnly: 0, fp: 0, unsure: 0 },
    heuristic: { n: 0, tp: 0, tpTestOnly: 0, fp: 0, unsure: 0 },
  };

  for (const item of labeledRows) {
    if (!detectorStats.has(item.detector)) {
      detectorStats.set(item.detector, {
        n: 0,
        tp: 0,
        tpTestOnly: 0,
        fp: 0,
        unsure: 0,
      });
    }

    const dStat = detectorStats.get(item.detector);
    dStat.n++;

    const finding = getFinding(item.repo, item.findingId);
    let isExact = EXACT_DETECTORS.has(item.detector);
    if (finding?.confidence) {
      isExact = finding.confidence === 'exact' || finding.confidence === 'static-exact';
    }
    const tier = isExact ? tierStats.exact : tierStats.heuristic;
    tier.n++;

    if (item.label === 'TP') {
      dStat.tp++;
      tier.tp++;
      overallTP++;
    } else if (item.label === 'TP-test-only') {
      dStat.tpTestOnly++;
      tier.tpTestOnly++;
      overallTPTestOnly++;
    } else if (item.label === 'FP') {
      dStat.fp++;
      tier.fp++;
      overallFP++;

      // Track snippet for FP pattern
      const snippet =
        finding?.evidence?.[0]?.snippet ||
        item.notes ||
        `${item.detector} at ${item.file}:${item.startLine}`;
      const normalizedSnippet = snippet.replace(/\r?\n/g, ' ').trim();
      fpPatterns.set(normalizedSnippet, (fpPatterns.get(normalizedSnippet) || 0) + 1);
    } else if (item.label === 'UNSURE') {
      dStat.unsure++;
      tier.unsure++;
      overallUNSURE++;
    }
  }

  // Generate Markdown / Text Summary
  const lines = [];

  lines.push('# Timebomb Pilot Precision Summary');
  lines.push('');
  lines.push(`- Total Labeled Findings: ${labeledRows.length}`);
  lines.push(`- TP: ${overallTP}`);
  lines.push(`- TP-test-only: ${overallTPTestOnly}`);
  lines.push(`- FP: ${overallFP}`);
  lines.push(`- UNSURE: ${overallUNSURE}`);
  lines.push('');

  const overallDenominator = overallTP + overallTPTestOnly + overallFP;
  lines.push('## Overall Precision');
  lines.push('');
  lines.push(
    `- **Strict Precision**: ${formatPercent(overallTP, overallDenominator)} (${overallTP}/${overallDenominator})`,
  );
  lines.push(
    `- **Lenient Precision**: ${formatPercent(overallTP + overallTPTestOnly, overallDenominator)} (${overallTP + overallTPTestOnly}/${overallDenominator})`,
  );
  lines.push('');

  lines.push('## Per-Detector Precision');
  lines.push('');
  lines.push(
    '| Detector | n | TP | TP-test-only | FP | UNSURE | Strict Precision | Lenient Precision | Status |',
  );
  lines.push('| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |');

  const sortedDetectors = Array.from(detectorStats.keys()).sort(compareCodepoints);
  for (const detector of sortedDetectors) {
    const s = detectorStats.get(detector);
    const denom = s.tp + s.tpTestOnly + s.fp;
    const strictPct = formatPercent(s.tp, denom);
    const lenientPct = formatPercent(s.tp + s.tpTestOnly, denom);

    // Below 80% strict flag: strict < 0.80 and labeled findings >= 10
    const isBelow80 = denom >= 10 && (denom === 0 ? false : s.tp / denom < 0.8);
    const status = isBelow80 ? 'BELOW-80%-STRICT' : 'OK';

    lines.push(
      `| ${detector} | ${s.n} | ${s.tp} | ${s.tpTestOnly} | ${s.fp} | ${s.unsure} | ${strictPct} | ${lenientPct} | ${status} |`,
    );
  }
  lines.push('');

  lines.push('## Precision by Confidence Tier');
  lines.push('');
  lines.push(
    '| Tier | n | TP | TP-test-only | FP | UNSURE | Strict Precision | Lenient Precision |',
  );
  lines.push('| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |');

  for (const tierName of ['exact', 'heuristic']) {
    const ts = tierStats[tierName];
    const tDenom = ts.tp + ts.tpTestOnly + ts.fp;
    lines.push(
      `| ${tierName} | ${ts.n} | ${ts.tp} | ${ts.tpTestOnly} | ${ts.fp} | ${ts.unsure} | ${formatPercent(ts.tp, tDenom)} | ${formatPercent(ts.tp + ts.tpTestOnly, tDenom)} |`,
    );
  }
  lines.push('');

  lines.push('## Top-5 False-Positive Patterns');
  lines.push('');
  if (fpPatterns.size === 0) {
    lines.push('None recorded.');
  } else {
    const sortedPatterns = Array.from(fpPatterns.entries()).sort((a, b) => {
      const diff = b[1] - a[1];
      if (diff !== 0) return diff;
      return compareCodepoints(a[0], b[0]);
    });

    const top5 = sortedPatterns.slice(0, 5);
    for (let i = 0; i < top5.length; i++) {
      const [pat, count] = top5[i];
      lines.push(`${i + 1}. [count=${count}] \`${pat}\``);
    }
  }
  lines.push('');

  return lines.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  let csvPath = '';
  let anonymize = false;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--anonymize') {
      anonymize = true;
    } else if (!args[i].startsWith('-') && !csvPath) {
      csvPath = args[i];
    }
  }

  if (!csvPath) {
    console.error('Usage: pnpm pilot:summarize <labels.csv> [--anonymize]');
    process.exit(1);
  }

  const resolvedCsvPath = path.resolve(csvPath);
  if (!fs.existsSync(resolvedCsvPath)) {
    console.error(`Labels CSV not found: ${resolvedCsvPath}`);
    process.exit(1);
  }

  const labelsCsvContent = fs.readFileSync(resolvedCsvPath, 'utf-8');
  const labelsDir = path.dirname(resolvedCsvPath);

  try {
    const output = summarizeLabels({
      labelsCsvContent,
      labelsDir,
      anonymize,
    });
    process.stdout.write(output);
  } catch (err) {
    console.error('[pilot:summarize] Error:', err.message);
    process.exit(1);
  }
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile)) {
  main();
}
