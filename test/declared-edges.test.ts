import fs from 'node:fs';
import os from 'node:os';
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { runPipeline } from '../packages/cli/src/pipeline.js';
import { reverseTraverse } from '../packages/graph/src/traversal.js';
import { DEFAULT_TIMEBOMB_CONFIG } from '../packages/core/src/config.js';

const CASCADE_DECLARED_DIR = path.resolve(__dirname, '../fixtures/cascade-declared');
const CASCADE_OBSERVES_DIR = path.resolve(__dirname, '../fixtures/cascade-observes');

describe('Phase R7b: Declared Edges (D2, T3, T4)', () => {
  const clockNow = '2026-12-10T00:00:00.000Z';

  it('declared-edge-pipeline: reach differs by exactly the nodes behind declared edge, edge has declared confidence and real line', async () => {
    // 1. Run with .timebomb.yml (default in directory)
    const withDeclaredResult = await runPipeline({
      repoPath: CASCADE_DECLARED_DIR,
      now: clockNow,
    });

    // 2. Run without .timebomb.yml (override with non-existent config or empty declaredEdges)
    const withoutDeclaredResult = await runPipeline({
      repoPath: CASCADE_DECLARED_DIR,
      configPath: path.join(CASCADE_DECLARED_DIR, 'non-existent.yml'),
      now: clockNow,
    });

    const certFindingWith = withDeclaredResult.report.findings.find(
      (f) => f.detectorId === 'TB-CERT-001',
    );
    expect(certFindingWith).toBeDefined();
    const impactWith = withDeclaredResult.report.impacts?.find(
      (imp) => imp.findingId === certFindingWith!.id,
    );
    expect(impactWith).toBeDefined();

    const certFindingWithout = withoutDeclaredResult.report.findings.find(
      (f) => f.detectorId === 'TB-CERT-001',
    );
    expect(certFindingWithout).toBeDefined();
    const impactWithout = withoutDeclaredResult.report.impacts?.find(
      (imp) => imp.findingId === certFindingWithout!.id,
    );
    expect(impactWithout).toBeDefined();

    // Verify declared edge exists in graph with declared confidence and line evidence
    const declaredEdge = withDeclaredResult.graphStore
      .getAllEdges()
      .find((e) => e.confidence === 'declared');
    expect(declaredEdge).toBeDefined();
    expect(declaredEdge!.kind).toBe('requires');
    expect(declaredEdge!.evidence.file).toBe('.timebomb.yml');
    expect(declaredEdge!.evidence.line).toBeGreaterThanOrEqual(1);

    // Verify worker node is in reach set with declared edge, but NOT without declared edge
    const workerNodeWith = withDeclaredResult.graphStore
      .getAllNodes()
      .find((n) => n.label === 'worker');
    expect(workerNodeWith).toBeDefined();

    // Hard reach with declared edge must include the worker node
    expect(impactWith!.hardReach).toBe(impactWithout!.hardReach + 1);

    // Verify reverse traversal reach includes worker with declared edge, but NOT without
    const traversalWith = reverseTraverse(certFindingWith!.nodeId, withDeclaredResult.graphStore);
    expect(traversalWith.hardNodes.has(workerNodeWith!.id)).toBe(true);

    const traversalWithout = reverseTraverse(
      certFindingWithout!.nodeId,
      withoutDeclaredResult.graphStore,
    );
    expect(traversalWithout.hardNodes.has(workerNodeWith!.id)).toBe(false);
  });

  it('observes-never-propagates: cert reach and entryPoints identical with and without .timebomb.yml; logger node in neither reach set', async () => {
    // 1. Run with .timebomb.yml (declaring logger observes web)
    const withObservesResult = await runPipeline({
      repoPath: CASCADE_OBSERVES_DIR,
      now: clockNow,
    });

    // 2. Run without .timebomb.yml
    const withoutObservesResult = await runPipeline({
      repoPath: CASCADE_OBSERVES_DIR,
      configPath: path.join(CASCADE_OBSERVES_DIR, 'non-existent.yml'),
      now: clockNow,
    });

    const certWith = withObservesResult.report.findings.find((f) => f.detectorId === 'TB-CERT-001');
    expect(certWith).toBeDefined();
    const impactWith = withObservesResult.report.impacts?.find(
      (imp) => imp.findingId === certWith!.id,
    );
    expect(impactWith).toBeDefined();

    const certWithout = withoutObservesResult.report.findings.find(
      (f) => f.detectorId === 'TB-CERT-001',
    );
    expect(certWithout).toBeDefined();
    const impactWithout = withoutObservesResult.report.impacts?.find(
      (imp) => imp.findingId === certWithout!.id,
    );
    expect(impactWithout).toBeDefined();

    // hardReach, degradedReach, entryPoints must be identical
    expect(impactWith!.hardReach).toBe(impactWithout!.hardReach);
    expect(impactWith!.degradedReach).toBe(impactWithout!.degradedReach);
    expect(impactWith!.entryPoints).toEqual(impactWithout!.entryPoints);

    // Verify logger node exists in the graph
    const loggerNode = withObservesResult.graphStore
      .getAllNodes()
      .find((n) => n.label === 'logger');
    expect(loggerNode).toBeDefined();

    // Logger must be in NEITHER reach set
    const reachedNodeIdsWith = new Set<string>();
    for (const p of impactWith!.paths) {
      for (const nid of p.nodes) reachedNodeIdsWith.add(nid);
    }
    expect(reachedNodeIdsWith.has(loggerNode!.id)).toBe(false);

    const reachedNodeIdsWithout = new Set<string>();
    for (const p of impactWithout!.paths) {
      for (const nid of p.nodes) reachedNodeIdsWithout.add(nid);
    }
    expect(reachedNodeIdsWithout.has(loggerNode!.id)).toBe(false);

    // Verify declared edge exists in withObservesResult
    const declaredEdge = withObservesResult.graphStore
      .getAllEdges()
      .find((e) => e.confidence === 'declared');
    expect(declaredEdge).toBeDefined();
    expect(declaredEdge!.kind).toBe('observes');
  });

  it('declared-bad-selector: unresolvable selector yields diagnostic and no crash', async () => {
    const badConfigPath = path.resolve(os.tmpdir(), '.timebomb.bad-selector.yml');
    fs.writeFileSync(
      badConfigPath,
      `version: '1.0'
declaredEdges:
  - from: 'service:docker-compose.yml#nonexistent'
    to: 'service:docker-compose.yml#web'
    kind: 'requires'
  - from: 'service:docker-compose.yml#web'
    to: 'service:docker-compose.yml#web'
    kind: 'requires'
  - from: 'service:docker-compose.yml#logger'
    to: 'service:docker-compose.yml#web'
    kind: 'invalid-kind'
`,
    );

    try {
      const result = await runPipeline({
        repoPath: CASCADE_OBSERVES_DIR,
        configPath: badConfigPath,
        now: clockNow,
      });

      expect(result).toBeDefined();
      expect(result.diagnostics).toBeDefined();
      expect(result.diagnostics.length).toBeGreaterThanOrEqual(3);

      const unresolvedDiag = result.diagnostics.find((d) => d.code === 'DECLARED_EDGE_UNRESOLVED');
      expect(unresolvedDiag).toBeDefined();
      expect(unresolvedDiag!.message).toContain('nonexistent');

      const selfLoopDiag = result.diagnostics.find((d) => d.code === 'DECLARED_EDGE_SELF_LOOP');
      expect(selfLoopDiag).toBeDefined();

      const invalidKindDiag = result.diagnostics.find(
        (d) => d.code === 'DECLARED_EDGE_INVALID_KIND',
      );
      expect(invalidKindDiag).toBeDefined();
    } finally {
      if (fs.existsSync(badConfigPath)) {
        fs.unlinkSync(badConfigPath);
      }
    }
  });
});
