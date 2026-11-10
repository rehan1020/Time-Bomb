import { describe, it, expect } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { runPipeline } from '../packages/cli/src/pipeline.js';
import { ALL_DETECTORS } from '../packages/detectors/src/registry.js';
import { walkRepository, TimebombClock, loadTimebombConfig } from '../packages/core/src/index.js';
import { parseFile } from '../packages/parsers/src/index.js';
import { runAllExtractors } from '../packages/extractors/src/index.js';

const FIXTURE_DIR = path.resolve('fixtures/linkage-all');
const SIMULATED_NOW = '2026-03-01T00:00:00.000Z';

describe('Phase R7a: Unified Node Identity and Linkage', () => {
  it('no-raw-createNodeId: packages/detectors and packages/extractors have zero raw createNodeId calls', () => {
    const packagesToCheck = ['packages/detectors/src', 'packages/extractors/src'];
    const rawCalls: Array<{ file: string; line: number; text: string }> = [];

    for (const pkg of packagesToCheck) {
      const fullDir = path.resolve(pkg);
      if (!fs.existsSync(fullDir)) continue;

      const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const res = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walk(res);
          } else if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.js'))) {
            const content = fs.readFileSync(res, 'utf-8');
            const lines = content.split('\n');
            for (let i = 0; i < lines.length; i++) {
              const line = lines[i]!;
              if (/\bcreateNodeId\s*\(/.test(line)) {
                rawCalls.push({
                  file: path.relative(path.resolve('.'), res).replace(/\\/g, '/'),
                  line: i + 1,
                  text: line.trim(),
                });
              }
            }
          }
        }
      };
      walk(fullDir);
    }

    expect(rawCalls).toEqual([]);
  });

  describe('detector-node-linkage: every registered detector links to an extracted node or existing module node', () => {
    // Parametrize over ALL_DETECTORS in registry
    for (const detector of ALL_DETECTORS) {
      it(`detector-node-linkage: ${detector.id} (${detector.name})`, async () => {
        const clock = new TimebombClock(SIMULATED_NOW);
        const config = loadTimebombConfig(FIXTURE_DIR);
        const walkRes = await walkRepository(FIXTURE_DIR, config);
        const parsedFiles = walkRes.files.map((f) =>
          parseFile(f.relativePath, f.content, { relativePath: f.relativePath }),
        );

        // Run extractors directly to capture the pre-pipeline graph nodes
        const { nodes } = runAllExtractors({
          repoPath: FIXTURE_DIR,
          files: parsedFiles,
          config,
          clock,
        });
        const nodeMap = new Map(nodes.map((n) => [n.id, n]));

        // Run single detector
        const findings = detector.detect({
          files: parsedFiles,
          clock,
          config,
        });

        // Fixture must trigger detector
        expect(findings.length).toBeGreaterThan(0);

        for (const finding of findings) {
          // Node must exist in extractor output (before pipeline fallback)
          const node = nodeMap.get(finding.nodeId);
          expect(node).toBeDefined();
          expect(node?.id).toBe(finding.nodeId);
        }
      });
    }
  });

  it('linkage-ids-are-relative: no finding nodeId or evidence path starts with / or a drive letter', async () => {
    const clock = new TimebombClock(SIMULATED_NOW);
    const config = loadTimebombConfig(FIXTURE_DIR);
    const walkRes = await walkRepository(FIXTURE_DIR, config);
    const parsedFiles = walkRes.files.map((f) =>
      parseFile(f.relativePath, f.content, { relativePath: f.relativePath }),
    );

    for (const detector of ALL_DETECTORS) {
      const findings = detector.detect({
        files: parsedFiles,
        clock,
        config,
      });

      for (const finding of findings) {
        // Assert nodeId is deterministic and does not contain absolute paths
        expect(finding.nodeId).toMatch(/^node_[0-9a-f]{64}$/);

        for (const ev of finding.evidence) {
          expect(ev.file).not.toMatch(/^[A-Za-z]:/);
          expect(ev.file).not.toMatch(/^\//);
          expect(ev.file).not.toContain('\\');
        }
      }
    }
  });

  it('eol-image-links-dockerfile: TB-EOL finding for base image reaches compose service (hardReach >= 1)', async () => {
    const result = await runPipeline({
      repoPath: FIXTURE_DIR,
      now: SIMULATED_NOW,
    });

    const eolFinding = result.report.findings.find(
      (f) => f.detectorId === 'TB-EOL-001' && f.evidence[0]?.file.includes('Dockerfile'),
    );
    expect(eolFinding).toBeDefined();

    const impact = result.report.impacts?.find((i) => i.findingId === eolFinding?.id);
    expect(impact).toBeDefined();
    expect(impact!.hardReach).toBeGreaterThanOrEqual(1);

    // Verify service is reached in impact paths
    const reachedNodes = new Set<string>();
    for (const path of impact!.paths) {
      for (const n of path.nodes) {
        reachedNodes.add(n);
      }
    }
    const serviceNode = result.graphStore.getAllNodes().find((n) => n.type === 'service');
    expect(serviceNode).toBeDefined();
    expect(reachedNodes.has(serviceNode!.id)).toBe(true);
  });

  it('gha-links-workflow: TB-GHA finding is attached to workflow/action node with at least one incident edge', async () => {
    const result = await runPipeline({
      repoPath: FIXTURE_DIR,
      now: SIMULATED_NOW,
    });

    const ghaFinding = result.report.findings.find((f) => f.detectorId === 'TB-GHA-001');
    expect(ghaFinding).toBeDefined();

    const ghaNode = result.graphStore.getNode(ghaFinding!.nodeId);
    expect(ghaNode).toBeDefined();

    // Incident edge check
    const incomingEdges = result.graphStore.getIncomingEdges(ghaFinding!.nodeId);
    expect(incomingEdges.length).toBeGreaterThanOrEqual(1);
  });
});
