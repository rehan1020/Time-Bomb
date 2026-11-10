import { Edge, ImpactPath, ImpactPathEdge, compareCodepoints } from '@timebomb/schema';
import { GraphStore } from './store.js';

/**
 * Finds up to maxPaths paths from startNodeId to targetNodeId using BFS/DFS.
 * Respects cycle detection.
 */
export function findPaths(
  startNodeId: string,
  targetNodeId: string,
  store: GraphStore,
  maxPaths: number = 3,
): ImpactPath[] {
  const resultPaths: ImpactPath[] = [];

  interface QueueItem {
    currentNode: string;
    nodePath: string[];
    edgePath: ImpactPathEdge[];
    visited: Set<string>;
  }

  const queue: QueueItem[] = [
    {
      currentNode: startNodeId,
      nodePath: [startNodeId],
      edgePath: [],
      visited: new Set([startNodeId]),
    },
  ];

  while (queue.length > 0 && resultPaths.length < maxPaths) {
    const item = queue.shift()!;

    if (item.currentNode === targetNodeId) {
      resultPaths.push({
        nodes: item.nodePath,
        edges: item.edgePath,
      });
      continue;
    }

    // Follow outgoing dependencies deterministically
    const outgoing = [...store.getOutgoingEdges(item.currentNode)].sort((a, b) =>
      compareCodepoints(`${a.to}:${a.kind}`, `${b.to}:${b.kind}`),
    );

    for (const edge of outgoing) {
      // "observes" edges never propagate
      if (edge.kind === 'observes') {
        continue;
      }

      if (!item.visited.has(edge.to)) {
        const nextVisited = new Set(item.visited);
        nextVisited.add(edge.to);

        const pathEdge: ImpactPathEdge = {
          from: edge.from,
          to: edge.to,
          kind: edge.kind,
          evidence: edge.evidence,
        };

        queue.push({
          currentNode: edge.to,
          nodePath: [...item.nodePath, edge.to],
          edgePath: [...item.edgePath, pathEdge],
          visited: nextVisited,
        });
      }
    }
  }

  return resultPaths;
}

/**
 * Performs reverse traversal from a target node (finding all callers / dependents that rely on it).
 */
export function reverseTraverse(
  targetNodeId: string,
  store: GraphStore,
): { hardNodes: Set<string>; degradedNodes: Set<string>; traversedEdges: Edge[] } {
  const hardNodes = new Set<string>();
  const degradedNodes = new Set<string>();
  const traversedEdges: Edge[] = [];
  const visited = new Set<string>();

  // Queue holds: { nodeId, isHard }
  const queue: Array<{ nodeId: string; isHard: boolean }> = [
    { nodeId: targetNodeId, isHard: true },
  ];
  visited.add(targetNodeId);

  while (queue.length > 0) {
    const { nodeId, isHard } = queue.shift()!;
    // Incoming edges point to nodes that depend on nodeId (caller -> callee) - sort deterministically
    const incoming = [...store.getIncomingEdges(nodeId)].sort((a, b) =>
      compareCodepoints(`${a.from}:${a.kind}`, `${b.from}:${b.kind}`),
    );

    for (const edge of incoming) {
      // observes never propagates
      if (edge.kind === 'observes') {
        continue;
      }

      traversedEdges.push(edge);
      const isNextHard = isHard && edge.kind === 'requires';

      if (edge.from !== targetNodeId) {
        if (isNextHard) {
          hardNodes.add(edge.from);
        } else {
          degradedNodes.add(edge.from);
        }
      }

      if (!visited.has(edge.from)) {
        visited.add(edge.from);
        queue.push({ nodeId: edge.from, isHard: isNextHard });
      }
    }
  }

  return { hardNodes, degradedNodes, traversedEdges };
}
