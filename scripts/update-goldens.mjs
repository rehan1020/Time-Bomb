import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runPipeline } from '../packages/cli/dist/pipeline.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
import { stableStringify } from '../packages/schema/dist/index.js';
import {
  renderJsonReport,
  renderMarkdownReport,
  renderSarifJson,
} from '../packages/report/dist/index.js';

const PINNED_NOW = '2026-12-10T00:00:00.000Z';
const FIXTURES = [
  'cascade-basic',
  'cascade-optional',
  'cascade-observes',
  'cascade-unresolved',
  'cascade-declared',
  'linkage-all',
  'helm-basic',
  'callgraph-basic',
];

async function updateGoldens() {
  const rootDir = path.resolve(__dirname, '..');
  const frozenSnapshot = JSON.parse(
    fs.readFileSync(path.join(rootDir, 'fixtures/wp5-eol/frozen-golden-snapshot.json'), 'utf-8'),
  );

  for (const name of FIXTURES) {
    const fixtureDir = path.join(rootDir, 'fixtures', name);
    if (!fs.existsSync(fixtureDir)) {
      console.warn(`Fixture directory ${fixtureDir} does not exist, skipping.`);
      continue;
    }

    const expectedDir = path.join(fixtureDir, 'expected');
    if (!fs.existsSync(expectedDir)) {
      fs.mkdirSync(expectedDir, { recursive: true });
    }

    console.log(`Generating goldens for ${name}...`);
    const result = await runPipeline({
      repoPath: fixtureDir,
      repoRef: name,
      now: PINNED_NOW,
      eolSnapshot: frozenSnapshot,
    });

    const reportJson = renderJsonReport(result.report);
    const graphJson =
      stableStringify(result.graphStore.toGraph(name, result.report.clock.now), 2) + '\n';
    const reportMd =
      renderMarkdownReport(result.report, { breakdowns: result.findingBreakdowns }) + '\n';
    const reportSarif = renderSarifJson(result.report) + '\n';

    fs.writeFileSync(path.join(expectedDir, 'report.json'), reportJson, 'utf-8');
    fs.writeFileSync(path.join(expectedDir, 'graph.json'), graphJson, 'utf-8');
    fs.writeFileSync(path.join(expectedDir, 'report.md'), reportMd, 'utf-8');
    fs.writeFileSync(path.join(expectedDir, 'report.sarif'), reportSarif, 'utf-8');
  }

  // Generate diff scenario goldens for diff-base vs diff-head
  const diffBaseDir = path.join(rootDir, 'fixtures', 'diff-base');
  const diffHeadDir = path.join(rootDir, 'fixtures', 'diff-head');
  if (fs.existsSync(diffBaseDir) && fs.existsSync(diffHeadDir)) {
    const diffExpectedDir = path.join(diffHeadDir, 'expected');
    if (!fs.existsSync(diffExpectedDir)) {
      fs.mkdirSync(diffExpectedDir, { recursive: true });
    }
    console.log('Generating diff goldens for diff-base vs diff-head...');
    const { runDiff } = await import('../packages/cli/dist/commands/diff.js');
    const diffMd = await runDiff({
      base: diffBaseDir,
      head: diffHeadDir,
      format: 'markdown',
      now: PINNED_NOW,
    });
    const diffJson = await runDiff({
      base: diffBaseDir,
      head: diffHeadDir,
      format: 'json',
      now: PINNED_NOW,
    });
    fs.writeFileSync(path.join(diffExpectedDir, 'diff.md'), diffMd.formatted + '\n', 'utf-8');
    fs.writeFileSync(path.join(diffExpectedDir, 'diff.json'), diffJson.formatted + '\n', 'utf-8');
  }

  console.log('All goldens successfully updated.');
}

updateGoldens().catch((err) => {
  console.error('Failed to update goldens:', err);
  process.exit(1);
});
