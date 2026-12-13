import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { GraphStore, reverseTraverse, calculateImpact } from '@rehan-shashi/timebomb-graph';
import { calculateChokepoints } from '@rehan-shashi/timebomb-scoring';
import { runPipeline, runWhatIf, runDiff } from '@rehan-shashi/timebomb';
import {
  renderJsonReport,
  renderMarkdownReport,
  renderSarifJson,
} from '@rehan-shashi/timebomb-report';
import {
  Node,
  createCertNodeId,
  createImageNodeId,
  createModuleNodeId,
  stableStringify,
} from '@rehan-shashi/timebomb-schema';

const ROOT_DIR = path.resolve(__dirname, '..');

function mkNode(
  id: string,
  type: Node['type'] = 'module',
  label?: string,
  file = 'src/a.ts',
): Node {
  return {
    id,
    type,
    label: label ?? id,
    location: { file, startLine: 1, endLine: 1 },
    env: 'prod',
  };
}

describe('Phase R19 Acceptance: Graph Scale, Dominator Chokepoints, Diff Rename, Cache & Incomplete Semantics', () => {
  it('dominator-chokepoint-matrix: identifies reverse-graph dominators over parallel diamonds, optional hubs, and cycles', () => {
    const store = new GraphStore();
    // Scenario:
    // - ep1, ep2 -> bridge -> sink (single point of failure!)
    // - ep1 -> left -> diamondSink AND ep1 -> right -> diamondSink (parallel diamond branches: left & right do NOT dominate ep1->diamondSink)
    // - opt1, opt2, opt3, opt4, opt5 -optional-> optHub (high fan-in optional hub, 0 hard-dominated entry points!)
    // - cycleA <-> cycleB -> cycleLeaf; ep3 -> cycleA (cycle termination + dominance)
    const nodes: Node[] = [
      mkNode('ep1', 'endpoint', 'GET /ep1'),
      mkNode('ep2', 'endpoint', 'GET /ep2'),
      mkNode('ep3', 'endpoint', 'GET /ep3'),
      mkNode('bridge', 'service', 'auth-bridge'),
      mkNode('sink', 'cert', 'auth.crt'),
      mkNode('left', 'module', 'left-mirror'),
      mkNode('right', 'module', 'right-mirror'),
      mkNode('diamondSink', 'service', 'diamond-sink'),
      mkNode('opt1', 'endpoint', 'GET /opt1'),
      mkNode('opt2', 'endpoint', 'GET /opt2'),
      mkNode('opt3', 'endpoint', 'GET /opt3'),
      mkNode('opt4', 'endpoint', 'GET /opt4'),
      mkNode('opt5', 'endpoint', 'GET /opt5'),
      mkNode('optHub', 'service', 'optional-hub'),
      mkNode('cycleA', 'service', 'cycle-a'),
      mkNode('cycleB', 'service', 'cycle-b'),
      mkNode('cycleLeaf', 'cert', 'cycle.crt'),
    ];
    for (const n of nodes) store.addNode(n);

    const add = (from: string, to: string, kind: 'requires' | 'optional' = 'requires') => {
      store.addEdge({
        from,
        to,
        kind,
        confidence: 'static-exact',
        evidence: { file: 'a.ts', line: 1 },
        fallback: kind === 'optional' ? 'try-catch' : 'none',
      });
    };

    add('ep1', 'bridge');
    add('ep2', 'bridge');
    add('bridge', 'sink');

    add('ep1', 'left');
    add('ep1', 'right');
    add('left', 'diamondSink');
    add('right', 'diamondSink');

    add('opt1', 'optHub', 'optional');
    add('opt2', 'optHub', 'optional');
    add('opt3', 'optHub', 'optional');
    add('opt4', 'optHub', 'optional');
    add('opt5', 'optHub', 'optional');

    add('ep3', 'cycleA');
    add('cycleA', 'cycleB');
    add('cycleB', 'cycleA');
    add('cycleA', 'cycleLeaf');

    const chokepoints = calculateChokepoints(store, { topN: 10 });
    const ids = chokepoints.map((c) => c.nodeId);

    // Bridge and sink strictly dominate ep1 & ep2 -> must rank ABOVE optional-only optHub!
    const sinkIdx = ids.indexOf('sink');
    const bridgeIdx = ids.indexOf('bridge');
    const optHubIdx = ids.indexOf('optHub');
    expect(sinkIdx).toBeGreaterThanOrEqual(0);
    expect(bridgeIdx).toBeGreaterThanOrEqual(0);
    if (optHubIdx !== -1) {
      expect(sinkIdx).toBeLessThan(optHubIdx);
      expect(bridgeIdx).toBeLessThan(optHubIdx);
    }

    // Parallel diamond branches (`left`, `right`) do NOT dominate ep1 -> diamondSink and must NOT be ranked as SPOF chokepoints
    expect(ids).not.toContain('left');
    expect(ids).not.toContain('right');
    // Cycle leaf still dominates ep3
    expect(ids).toContain('cycleLeaf');
  });

  it('scc-cycle-reach: handles cycles via SCC condensation and ensures hard wins over degraded when both paths exist', () => {
    const store = new GraphStore();
    for (const id of ['leaf', 'midOpt', 'midHard', 'caller', 'cyc1', 'cyc2', 'cyc3']) {
      store.addNode(mkNode(id, id === 'caller' ? 'endpoint' : 'module'));
    }

    const add = (from: string, to: string, kind: 'requires' | 'optional' = 'requires') => {
      store.addEdge({
        from,
        to,
        kind,
        confidence: 'static-exact',
        evidence: { file: 'a.ts', line: 1 },
        fallback: kind === 'optional' ? 'try-catch' : 'none',
      });
    };

    // Short optional path: caller -optional-> leaf (distance 1)
    // Longer hard path: caller -> midHard -> cyc1 <-> cyc2 -> leaf (distance 4!)
    add('caller', 'leaf', 'optional');
    add('caller', 'midHard', 'requires');
    add('midHard', 'cyc1', 'requires');
    add('cyc1', 'cyc2', 'requires');
    add('cyc2', 'cyc1', 'requires');
    add('cyc2', 'cyc3', 'requires');
    add('cyc3', 'cyc1', 'requires');
    add('cyc1', 'leaf', 'requires');

    add('midOpt', 'leaf', 'optional');

    const rev = reverseTraverse('leaf', store);
    // CRITICAL: `caller` has BOTH a 1-hop optional path and a multi-hop hard path through a cycle -> hard MUST win!
    expect(rev.hardNodes.has('caller')).toBe(true);
    expect(rev.degradedNodes.has('caller')).toBe(false);
    expect(rev.hardNodes.has('cyc1')).toBe(true);
    expect(rev.hardNodes.has('cyc2')).toBe(true);
    expect(rev.hardNodes.has('cyc3')).toBe(true);
    expect(rev.degradedNodes.has('midOpt')).toBe(true);

    const impact = calculateImpact('leaf', store);
    expect(impact.hardReach).toBe(5); // cyc1, cyc2, cyc3, midHard, caller
    expect(impact.degradedReach).toBe(1); // midOpt only
  });

  it('hub-explosion-bounded: handles 50,000-node fan-in hub deterministically and within linear time budget', () => {
    const store = new GraphStore();
    store.addNode(mkNode('hub', 'cert', 'shared-root.crt'));
    const N = 50_000;
    for (let i = 0; i < N; i++) {
      const id = `m_${String(i).padStart(5, '0')}`;
      store.addNode(mkNode(id, i === 0 ? 'endpoint' : 'module'));
      store.addEdge({
        from: id,
        to: 'hub',
        kind: 'requires',
        confidence: 'static-exact',
        evidence: { file: 'hub.ts', line: 1 },
        fallback: 'none',
      });
    }

    const start = Date.now();
    const rev1 = reverseTraverse('hub', store);
    const rev2 = reverseTraverse('hub', store); // memoized!
    const cp = calculateChokepoints(store, { topN: 5 });
    const elapsed = Date.now() - start;

    expect(rev1.hardNodes.size).toBe(N);
    expect(rev2.hardNodes.size).toBe(N);
    expect(cp[0]?.nodeId).toBe('hub');
    expect(cp[0]?.reach).toBe(N);
    expect(elapsed).toBeLessThan(10000);
  });

  it('union-reach-once: whatif --date deduplicates shared downstream nodes across multiple detonating findings', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r19-union-'));
    try {
      fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
      fs.writeFileSync(
        path.join(tmp, 'package.json'),
        JSON.stringify({
          name: 'union-test',
          version: '1.0.0',
          engines: { node: '18.x' }, // EOL finding on package.json
        }),
      );
      fs.writeFileSync(
        path.join(tmp, 'src/a.ts'),
        'import pkg from "../package.json";\n// TODO(2026-06-01): task\nexport const x = pkg.version;\n',
      );
      fs.writeFileSync(
        path.join(tmp, 'src/server.ts'),
        'import express from "express";\nimport { x } from "./a";\nconst app = express();\napp.get("/u", (_q, r) => r.send(x));\n',
      );
      fs.writeFileSync(path.join(tmp, 'Dockerfile'), 'FROM node:18-alpine\nCOPY . .\n');

      const out = await runWhatIf({
        repoPath: tmp,
        now: '2026-12-10T00:00:00.000Z',
        date: '2027-01-01',
      });
      // Must count union hard reach accurately across all affected callers, not just paths edges!
      const match = /Union Hard Reach:\s+(\d+) node\(s\)/.exec(out);
      expect(match).not.toBeNull();
      const count = Number(match![1]);
      expect(count).toBeGreaterThanOrEqual(2);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('rename-stable-diff: moved file with identical content hash matches as renamed rather than removed+added', async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r19-ren-base-'));
    const headDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r19-ren-head-'));
    try {
      const certFixture = fs.readFileSync(
        path.join(ROOT_DIR, 'fixtures/cascade-basic/certs/server.crt'),
        'utf-8',
      );
      fs.mkdirSync(path.join(baseDir, 'certs'), { recursive: true });
      fs.writeFileSync(path.join(baseDir, 'certs/server.crt'), certFixture);

      fs.mkdirSync(path.join(headDir, 'tls'), { recursive: true });
      fs.writeFileSync(path.join(headDir, 'tls/server.crt'), certFixture);

      const { diff } = await runDiff({
        base: baseDir,
        head: headDir,
        now: '2026-12-10T00:00:00.000Z',
      });

      expect(diff.addedFindings.length).toBe(0);
      expect(diff.resolvedFindings.length).toBe(0);
      expect(diff.renamedFindings?.length ?? 0).toBe(1);
    } finally {
      fs.rmSync(baseDir, { recursive: true, force: true });
      fs.rmSync(headDir, { recursive: true, force: true });
    }
  });

  it('graph-truncation-diagnostic & incomplete-flag-semantics: truncates oversized graph deterministically and sets incomplete flags', async () => {
    const res = await runPipeline({
      repoPath: path.join(ROOT_DIR, 'fixtures/cascade-basic'),
      repoRef: 'trunc-test',
      now: '2026-12-10T00:00:00.000Z',
      maxGraphNodes: 2,
    } as Parameters<typeof runPipeline>[0]);

    expect(res.diagnostics.some((d) => d.code === 'GRAPH_TRUNCATED')).toBe(true);
    expect(res.report.incomplete).toBe(true);
    expect(res.report.incompleteReasons).toContain('GRAPH_TRUNCATED');
    expect(res.graphStore.nodeCount()).toBeLessThanOrEqual(2);
    const md = renderMarkdownReport(res.report);
    expect(md).toContain('INCOMPLETE');
    const sarif = JSON.parse(renderSarifJson(res.report));
    expect(JSON.stringify(sarif)).toContain('GRAPH_TRUNCATED');
    void renderJsonReport;
    void createCertNodeId;
    void createImageNodeId;
    void createModuleNodeId;
  });

  it('cache-cold-warm-identical & cache-corruption-recovers: out-of-repo content-hash cache recovers on corruption and produces byte-identical outputs', async () => {
    const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r19-cache-'));
    try {
      const fixtureDir = path.join(ROOT_DIR, 'fixtures/cascade-basic');
      const cold = await runPipeline({
        repoPath: fixtureDir,
        repoRef: 'cache-test',
        now: '2026-12-10T00:00:00.000Z',
        cacheDir,
      } as Parameters<typeof runPipeline>[0]);

      const cacheFiles = fs.readdirSync(cacheDir);
      expect(cacheFiles.length).toBeGreaterThan(0);

      const warm = await runPipeline({
        repoPath: fixtureDir,
        repoRef: 'cache-test',
        now: '2026-12-10T00:00:00.000Z',
        cacheDir,
      } as Parameters<typeof runPipeline>[0]);

      expect(renderJsonReport(cold.report)).toBe(renderJsonReport(warm.report));
      expect(stableStringify(cold.graphStore.toGraph())).toBe(
        stableStringify(warm.graphStore.toGraph()),
      );

      // Corrupt every cache entry on disk; next run must recover gracefully with identical bytes!
      for (const f of cacheFiles) {
        fs.writeFileSync(path.join(cacheDir, f), '{"corrupt": true, "checksum": "bad"', 'utf-8');
      }

      const recovered = await runPipeline({
        repoPath: fixtureDir,
        repoRef: 'cache-test',
        now: '2026-12-10T00:00:00.000Z',
        cacheDir,
      } as Parameters<typeof runPipeline>[0]);

      expect(renderJsonReport(cold.report)).toBe(renderJsonReport(recovered.report));
    } finally {
      fs.rmSync(cacheDir, { recursive: true, force: true });
    }
  });

  it('parallel-identical-1-2-N: 1, 2, and 4 workers produce byte-identical outputs', async () => {
    const fixtureDir = path.join(ROOT_DIR, 'fixtures/linkage-all');
    const r1 = await runPipeline({
      repoPath: fixtureDir,
      repoRef: 'par-test',
      now: '2026-12-10T00:00:00.000Z',
      workers: 1,
    } as Parameters<typeof runPipeline>[0]);
    const r2 = await runPipeline({
      repoPath: fixtureDir,
      repoRef: 'par-test',
      now: '2026-12-10T00:00:00.000Z',
      workers: 2,
    } as Parameters<typeof runPipeline>[0]);
    const r4 = await runPipeline({
      repoPath: fixtureDir,
      repoRef: 'par-test',
      now: '2026-12-10T00:00:00.000Z',
      workers: 4,
    } as Parameters<typeof runPipeline>[0]);

    expect(renderJsonReport(r1.report)).toBe(renderJsonReport(r2.report));
    expect(renderJsonReport(r1.report)).toBe(renderJsonReport(r4.report));
    expect(stableStringify(r1.graphStore.toGraph())).toBe(stableStringify(r4.graphStore.toGraph()));
  });

  it('incomplete-fail-on-gate & streaming-graph: runScan returns exit code 5 under --fail-on-incomplete and writeGraphStreaming matches stableStringify byte-for-byte', async () => {
    const { runScan } = await import('@rehan-shashi/timebomb');
    const { writeGraphStreaming } = await import('@rehan-shashi/timebomb-graph');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r19-inc-'));
    try {
      const scanRes = await runScan({
        repoPath: path.join(ROOT_DIR, 'fixtures/cascade-basic'),
        repoRef: 'inc-gate',
        now: '2026-12-10T00:00:00.000Z',
        maxGraphNodes: 2,
        failOnIncomplete: true,
      });
      expect(scanRes.report.incomplete).toBe(true);
      expect(scanRes.exitCode).toBe(5);

      const streamedPath = path.join(tmp, 'streamed.graph.json');
      const graphObj = {
        schemaVersion: '1.6.0' as const,
        nodes: [mkNode('a', 'module'), mkNode('b', 'cert')],
        edges: [
          {
            from: 'a',
            to: 'b',
            kind: 'requires' as const,
            confidence: 'static-exact' as const,
            evidence: { file: 'a.ts', line: 1 },
            fallback: 'none' as const,
          },
        ],
        createdAt: '2026-12-10T00:00:00.000Z',
      };
      await writeGraphStreaming(graphObj, streamedPath);
      expect(fs.readFileSync(streamedPath, 'utf-8')).toBe(stableStringify(graphObj, 2));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('benchmark-baseline-gate: scripts/benchmark.mjs evaluates synthetic results against fixtures/benchmark-baseline.json', async () => {
    const benchScript = path.join(ROOT_DIR, 'scripts/benchmark.mjs');
    const baselinePath = path.join(ROOT_DIR, 'fixtures/benchmark-baseline.json');
    const perfDoc = path.join(ROOT_DIR, 'docs/performance.md');
    expect(fs.existsSync(benchScript)).toBe(true);
    expect(fs.existsSync(baselinePath)).toBe(true);
    expect(fs.existsSync(perfDoc)).toBe(true);
    const { evaluateBaseline } = await import('../scripts/benchmark.mjs');
    const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf-8'));
    expect(evaluateBaseline({ hub_50k_nodes: { ms: 50, rssMb: 120 } }, baseline).passed).toBe(true);
    expect(evaluateBaseline({ hub_50k_nodes: { ms: 999999, rssMb: 120 } }, baseline).passed).toBe(
      false,
    );
  });
});
