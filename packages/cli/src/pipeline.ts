import path from 'node:path';
import { walkRepository, TimebombClock, loadTimebombConfig } from '@timebomb/core';
import { parseFile, ParsedFile } from '@timebomb/parsers';
import { runAllDetectors } from '@timebomb/detectors';
import { runAllExtractors } from '@timebomb/extractors';
import { GraphStore, calculateImpact } from '@timebomb/graph';
import { scoreFinding, calculateChokepoints, ScoreBreakdown } from '@timebomb/scoring';
import { checkDefaultSnapshotStaleness } from '@timebomb/eol-data';
import type { Report, Impact, Node, NodeType } from '@timebomb/schema';
import { CURRENT_SCHEMA_VERSION, createModuleNodeId } from '@timebomb/schema';

export interface PipelineOptions {
  repoPath: string;
  repoRef?: string;
  now?: string;
  configPath?: string;
  minConfidence?: 'exact' | 'heuristic';
}

export interface PipelineResult {
  report: Report;
  graphStore: GraphStore;
  staleSnapshot: boolean;
  findingScores: Map<string, number>;
  findingBreakdowns: Map<string, ScoreBreakdown>;
}

function inferNodeType(detectorId: string): NodeType {
  if (detectorId.startsWith('TB-CERT')) return 'cert';
  if (detectorId.startsWith('TB-KEY')) return 'key';
  if (detectorId.startsWith('TB-EOL')) return 'dependency';
  if (detectorId.startsWith('TB-CRON')) return 'cron';
  if (detectorId.startsWith('TB-GHA')) return 'workflow';
  return 'module';
}

export async function runPipeline(options: PipelineOptions): Promise<PipelineResult> {
  const repoPath = path.resolve(options.repoPath);
  const clock = new TimebombClock(options.now);
  const config = loadTimebombConfig(options.configPath ?? repoPath);

  // Stage 1: Walk
  const walkResult = await walkRepository(repoPath, config);
  const files = walkResult.files;

  // Stage 2: Parse
  const parsedFiles: ParsedFile[] = [];
  for (const file of files) {
    const parsed = parseFile(file.path, file.content, { relativePath: file.relativePath });
    parsedFiles.push(parsed);
  }

  // Stage 3: Detect
  const effectiveConfig = options.minConfidence
    ? {
        ...config,
        detectors: {
          ...config.detectors,
          minConfidence: options.minConfidence,
        },
      }
    : config;

  const rawFindings = runAllDetectors({
    files: parsedFiles,
    clock,
    config: effectiveConfig,
  });

  // Stage 4: Extract
  const extraction = runAllExtractors({
    files: parsedFiles,
    config,
  });

  // Stage 5: Link
  const graphStore = new GraphStore();
  for (const node of extraction.nodes) {
    graphStore.addNode(node);
  }
  for (const edge of extraction.edges) {
    graphStore.addEdge(edge);
  }

  // Ensure all finding nodes exist in the graph
  let unresolvedFindingsCount = 0;
  for (const finding of rawFindings) {
    if (!graphStore.getNode(finding.nodeId)) {
      unresolvedFindingsCount++;
      const ev = finding.evidence[0];
      const virtualNode: Node = {
        id: finding.nodeId,
        type: inferNodeType(finding.detectorId),
        label: ev?.snippet?.slice(0, 80) || `${finding.detectorId} trigger`,
        location: {
          file: ev?.file ?? '',
          startLine: ev?.startLine ?? 1,
          endLine: ev?.endLine ?? 1,
        },
        env: 'unknown',
        meta: { detectorId: finding.detectorId, unresolved: true },
      };
      graphStore.addNode(virtualNode);

      // Connect to module node if exists for file with honest static-heuristic confidence
      if (ev?.file) {
        const fileNodeId = createModuleNodeId(ev.file);
        if (graphStore.getNode(fileNodeId)) {
          graphStore.addEdge({
            from: fileNodeId,
            to: virtualNode.id,
            kind: 'requires',
            confidence: 'static-heuristic',
            evidence: {
              file: ev.file,
              line: ev.startLine,
              endLine: ev.endLine,
              description: 'finding attached to enclosing module; node not modeled by an extractor',
            },
            fallback: 'none',
          });
        }
      }
    }
  }

  // Stage 6: Propagate
  const impacts: Impact[] = [];
  const findingScores = new Map<string, number>();
  const findingBreakdowns = new Map<string, ScoreBreakdown>();

  for (const finding of rawFindings) {
    const impact = calculateImpact(finding.nodeId, graphStore, { findingId: finding.id });
    impacts.push(impact);

    const node =
      graphStore.getNode(finding.nodeId) ??
      ({
        id: finding.nodeId,
        type: inferNodeType(finding.detectorId),
        label: finding.detectorId,
        location: { file: finding.evidence[0]?.file ?? '', startLine: 1, endLine: 1 },
        env: 'unknown',
      } as Node);

    const scoreResult = scoreFinding(finding, impact, node, graphStore);
    findingScores.set(finding.id, scoreResult.finalScore);
    findingBreakdowns.set(finding.id, scoreResult);
  }

  impacts.sort((a, b) =>
    (a.findingId ?? a.nodeId ?? '').localeCompare(b.findingId ?? b.nodeId ?? ''),
  );

  // Deterministically sort findings by rank:
  // Primary: highest score first
  // Secondary: daysRemaining ascending (earliest detonation first, indefinite/null last)
  // Tertiary: deterministic finding ID
  const sortedFindings = [...rawFindings].sort((a, b) => {
    const scoreA = findingScores.get(a.id) ?? 0;
    const scoreB = findingScores.get(b.id) ?? 0;
    const diff = scoreB - scoreA;
    if (diff !== 0) return diff;
    const timeA = a.daysRemaining ?? Number.MAX_SAFE_INTEGER;
    const timeB = b.daysRemaining ?? Number.MAX_SAFE_INTEGER;
    const timeDiff = timeA - timeB;
    if (timeDiff !== 0) return timeDiff;
    return a.id.localeCompare(b.id);
  });

  // Stage 7: Score chokepoints
  const chokepoints = calculateChokepoints(graphStore);

  // Check EOL snapshot staleness
  const staleness = checkDefaultSnapshotStaleness(clock.nowDate());

  // Stage 8: Formulate Report
  const report: Report = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    repoRef: options.repoRef ?? 'repository',
    scannedAt: clock.nowIso(),
    clock: {
      now: clock.nowIso(),
      isSimulated: clock.isSimulated(),
    },
    findings: sortedFindings,
    graphStats: {
      nodeCount: graphStore.getAllNodes().length,
      edgeCount: graphStore.getAllEdges().length,
    },
    chokepoints,
    impacts,
  };

  return {
    report,
    graphStore,
    staleSnapshot: staleness.isStale,
    findingScores,
    findingBreakdowns,
  };
}
