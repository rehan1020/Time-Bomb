import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { runPipeline } from '../packages/cli/dist/pipeline.js';
import { GraphStore, reverseTraverse } from '../packages/graph/dist/index.js';
import { calculateChokepoints } from '../packages/scoring/dist/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function mkSyntheticFilesRepo(dir, count, linesPerFile) {
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  const body = Array.from({ length: linesPerFile }, (_, i) => `export const v${i} = ${i};`).join(
    '\n',
  );
  for (let i = 0; i < count; i++) {
    fs.writeFileSync(path.join(dir, 'src', `mod_${String(i).padStart(5, '0')}.ts`), `${body}\n`);
  }
}

export function evaluateBaseline(results, baseline) {
  const mult = baseline.toleranceMultiplier ?? 3;
  const failures = [];
  for (const [key, spec] of Object.entries(baseline.profiles)) {
    const measured = results[key];
    if (!measured) continue;
    if (measured.ms > spec.p95Ms * mult) {
      failures.push(
        `${key}: elapsed ${measured.ms.toFixed(1)}ms exceeded budget ${spec.p95Ms * mult}ms`,
      );
    }
    if (measured.rssMb > spec.peakRssMb * mult) {
      failures.push(
        `${key}: RSS ${measured.rssMb.toFixed(1)}MB exceeded budget ${spec.peakRssMb * mult}MB`,
      );
    }
  }
  return { passed: failures.length === 0, failures };
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const isFull = args.has('--full');
  const shouldCheck = args.has('--check');

  const baseline = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'fixtures/benchmark-baseline.json'), 'utf-8'),
  );
  const results = {};

  // Profile 1: Hub 50,000 fan-in graph traversal + dominator chokepoints
  {
    const store = new GraphStore();
    store.addNode({
      id: 'hub',
      type: 'cert',
      label: 'hub.crt',
      location: { file: 'hub.crt', startLine: 1, endLine: 1 },
      env: 'prod',
    });
    for (let i = 0; i < 50_000; i++) {
      const id = `m_${String(i).padStart(5, '0')}`;
      store.addNode({
        id,
        type: i === 0 ? 'endpoint' : 'module',
        label: id,
        location: { file: `${id}.ts`, startLine: 1, endLine: 1 },
        env: 'prod',
      });
      store.addEdge({
        from: id,
        to: 'hub',
        kind: 'requires',
        confidence: 'static-exact',
        evidence: { file: 'hub.ts', line: 1 },
        fallback: 'none',
      });
    }
    const t0 = performance.now();
    reverseTraverse('hub', store);
    calculateChokepoints(store, { topN: 10 });
    const dt = performance.now() - t0;
    results.hub_50k_nodes = {
      ms: dt,
      rssMb: process.memoryUsage().rss / (1024 * 1024),
    };
  }

  // Profile 2: Deep import chain + small/medium repo scan
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-bench-'));
  try {
    const chainDir = path.join(tmpBase, 'chain');
    fs.mkdirSync(path.join(chainDir, 'src'), { recursive: true });
    for (let i = 0; i < 400; i++) {
      const imp = i > 0 ? `import './c_${i - 1}';\n` : '';
      fs.writeFileSync(path.join(chainDir, 'src', `c_${i}.ts`), `${imp}export const c = ${i};\n`);
    }
    const t0 = performance.now();
    await runPipeline({ repoPath: chainDir, now: '2026-12-10T00:00:00.000Z' });
    results.hostile_deep_chain = {
      ms: performance.now() - t0,
      rssMb: process.memoryUsage().rss / (1024 * 1024),
    };

    const fileCount = isFull ? 1000 : 200;
    const smallDir = path.join(tmpBase, 'small');
    mkSyntheticFilesRepo(smallDir, fileCount, isFull ? 100 : 20);
    const t1 = performance.now();
    await runPipeline({ repoPath: smallDir, now: '2026-12-10T00:00:00.000Z' });
    results.small_1k_files = {
      ms: performance.now() - t1,
      rssMb: process.memoryUsage().rss / (1024 * 1024),
    };
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }

  console.log(JSON.stringify(results, null, 2));

  if (shouldCheck) {
    const verdict = evaluateBaseline(results, baseline);
    if (!verdict.passed) {
      console.error('Benchmark regression detected:\n' + verdict.failures.join('\n'));
      process.exit(1);
    }
    console.log('Benchmark gate PASSED against baseline.');
  }
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isEntrypoint) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
