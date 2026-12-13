import { Node, Edge, Diagnostic, compareCodepoints } from '@rehan-shashi/timebomb-schema';
import { Extractor, ExtractorContext, ExtractionResult } from './types.js';
import { DockerExtractor } from './docker.js';
import { ComposeExtractor } from './compose.js';
import { HelmK8sExtractor } from './helm-k8s.js';
import { CiExtractor } from './ci.js';
import { EnvExtractor } from './env.js';
import { ImportsExtractor } from './imports.js';
import { EntrypointsExtractor } from './entrypoints.js';
import { tagEdgeFallbacks } from './fallback-tagger.js';

export const ALL_EXTRACTORS: Extractor[] = [
  new DockerExtractor(),
  new ComposeExtractor(),
  new HelmK8sExtractor(),
  new CiExtractor(),
  new EnvExtractor(),
  new ImportsExtractor(),
  new EntrypointsExtractor(),
];

/**
 * Runs all edge and node extractors, processes fallbacks, adds declared edges,
 * and returns deterministically deduplicated nodes and edges.
 */
export function runAllExtractors(
  context: ExtractorContext,
  extractors: Extractor[] = ALL_EXTRACTORS,
): ExtractionResult {
  const nodeMap = new Map<string, Node>();
  let allEdges: Edge[] = [];
  const diagnostics: Diagnostic[] = [];

  for (const extractor of extractors) {
    try {
      const res = extractor.extract(context);
      for (const n of res.nodes) {
        if (!nodeMap.has(n.id)) {
          nodeMap.set(n.id, n);
        }
      }
      allEdges.push(...res.edges);
      if (res.diagnostics) {
        diagnostics.push(...res.diagnostics);
      }
    } catch (err) {
      console.warn(`[Extractor ${extractor.name}] Error:`, err);
      diagnostics.push({
        code: 'EXTRACTOR_ERROR',
        message: `Extractor ${extractor.name} failed: ${err instanceof Error ? err.message : String(err)}`,
        severity: 'warning',
      });
    }
  }

  // Apply fallback tagger
  allEdges = tagEdgeFallbacks(allEdges, context.files);

  // Deduplicate edges deterministically by from + to + kind
  const edgeKeySet = new Set<string>();
  const uniqueEdges: Edge[] = [];

  for (const edge of allEdges) {
    const key = `${edge.from}->${edge.to}:${edge.kind}`;
    if (!edgeKeySet.has(key)) {
      edgeKeySet.add(key);
      uniqueEdges.push(edge);
    }
  }

  // Sort nodes and edges deterministically
  const sortedNodes = Array.from(nodeMap.values()).sort((a, b) => compareCodepoints(a.id, b.id));
  const sortedEdges = uniqueEdges.sort((a, b) =>
    compareCodepoints(`${a.from}->${a.to}`, `${b.from}->${b.to}`),
  );

  return { nodes: sortedNodes, edges: sortedEdges, diagnostics };
}
