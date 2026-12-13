import { Impact, ImpactPath, compareCodepoints } from '@rehan-shashi/timebomb-schema';
import { GraphStore } from './store.js';
import { reverseTraverse, findPaths } from './traversal.js';

export interface PropagateOptions {
  findingId?: string;
  maxPaths?: number;
}

/**
 * Calculates the blast radius / impact of a detonated node or finding.
 *
 * Rules:
 * - Hard dependencies ("requires") propagate to hardReach.
 * - Degraded dependencies ("optional") propagate to degradedReach.
 * - Non-blocking dependencies ("observes") NEVER propagate.
 * - Cycles are terminated via visited tracking.
 * - Always reports lowerBound: true.
 */
export function calculateImpact(
  failedNodeId: string,
  store: GraphStore,
  options?: PropagateOptions,
): Impact {
  const { hardNodes, degradedNodes } = reverseTraverse(failedNodeId, store);

  // Identify entry points among affected nodes (endpoints, cron triggers, external ingress)
  const allAffectedSorted = [...new Set([...hardNodes, ...degradedNodes])].sort(compareCodepoints);
  const entryPoints: string[] = [];

  for (const nodeId of allAffectedSorted) {
    const node = store.getNode(nodeId);
    if (node && (node.type === 'endpoint' || node.type === 'cron' || node.type === 'workflow')) {
      entryPoints.push(nodeId);
    }
  }
  entryPoints.sort(compareCodepoints);

  // Generate top-K paths from entry points down to the failed node
  const paths: ImpactPath[] = [];
  const maxPaths = options?.maxPaths ?? 3;

  for (const ep of entryPoints) {
    if (paths.length >= maxPaths) break;
    const epPaths = findPaths(ep, failedNodeId, store, maxPaths - paths.length);
    paths.push(...epPaths);
  }

  // If no entry points found but affected nodes exist, generate paths from roots
  if (paths.length === 0 && allAffectedSorted.length > 0) {
    for (const affected of allAffectedSorted) {
      if (paths.length >= maxPaths) break;
      const rootPaths = findPaths(affected, failedNodeId, store, 1);
      paths.push(...rootPaths);
    }
  }

  paths.sort((a, b) => compareCodepoints(a.nodes.join('->'), b.nodes.join('->')));

  return {
    findingId: options?.findingId,
    nodeId: failedNodeId,
    hardReach: hardNodes.size,
    degradedReach: degradedNodes.size,
    entryPoints: entryPoints.sort(compareCodepoints),
    paths,
    lowerBound: true,
  };
}
