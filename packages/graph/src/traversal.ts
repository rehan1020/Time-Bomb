import { Edge, ImpactPath, ImpactPathEdge, compareCodepoints } from '@rehan-shashi/timebomb-schema';
import { GraphStore, ReverseDominatorSummary } from './store.js';

export const DEFAULT_MAX_TRAVERSAL_STEPS = 500_000;
export const DEFAULT_MAX_PATH_STEPS = 50_000;

export interface TraverseOptions {
  maxSteps?: number;
}

export interface StronglyConnectedComponent {
  id: string;
  nodes: string[];
}

/**
 * Finds up to maxPaths simple paths from startNodeId to targetNodeId using
 * an index-pointer BFS with parent links and a deterministic step budget (DET-2).
 */
export function findPaths(
  startNodeId: string,
  targetNodeId: string,
  store: GraphStore,
  maxPaths: number = 3,
  maxSteps: number = DEFAULT_MAX_PATH_STEPS,
): ImpactPath[] {
  if (maxPaths <= 0) return [];
  if (startNodeId === targetNodeId) {
    return [{ nodes: [startNodeId], edges: [] }];
  }

  interface BfsRecord {
    nodeId: string;
    parentIdx: number;
    viaEdge?: Edge;
    depth: number;
  }

  const records: BfsRecord[] = [{ nodeId: startNodeId, parentIdx: -1, depth: 0 }];
  const resultPaths: ImpactPath[] = [];
  let head = 0;
  let steps = 0;
  const maxDepth = 64;

  const isInBranch = (recIdx: number, candidateNode: string): boolean => {
    let cur = recIdx;
    while (cur !== -1) {
      if (records[cur]!.nodeId === candidateNode) return true;
      cur = records[cur]!.parentIdx;
    }
    return false;
  };

  while (head < records.length && resultPaths.length < maxPaths && steps < maxSteps) {
    const recIdx = head++;
    const rec = records[recIdx]!;
    steps++;

    if (rec.depth >= maxDepth) continue;

    const outgoing = [...store.getOutgoingEdges(rec.nodeId)].sort((a, b) =>
      compareCodepoints(`${a.to}:${a.kind}`, `${b.to}:${b.kind}`),
    );

    for (const edge of outgoing) {
      if (edge.kind === 'observes') continue;
      if (steps >= maxSteps || resultPaths.length >= maxPaths) break;

      if (edge.to === targetNodeId) {
        const nodesRev: string[] = [targetNodeId];
        const edgesRev: ImpactPathEdge[] = [
          {
            from: edge.from,
            to: edge.to,
            kind: edge.kind,
            evidence: edge.evidence,
          },
        ];
        let cur = recIdx;
        while (cur !== -1) {
          const item = records[cur]!;
          nodesRev.push(item.nodeId);
          if (item.viaEdge) {
            edgesRev.push({
              from: item.viaEdge.from,
              to: item.viaEdge.to,
              kind: item.viaEdge.kind,
              evidence: item.viaEdge.evidence,
            });
          }
          cur = item.parentIdx;
        }
        resultPaths.push({
          nodes: nodesRev.reverse(),
          edges: edgesRev.reverse(),
        });
        continue;
      }

      if (!isInBranch(recIdx, edge.to)) {
        records.push({
          nodeId: edge.to,
          parentIdx: recIdx,
          viaEdge: edge,
          depth: rec.depth + 1,
        });
      }
    }
  }

  return resultPaths;
}

/**
 * Performs 2-pass memoized reverse traversal from a target node:
 * Pass 1 collects all nodes reachable strictly over `requires` edges (hardNodes).
 * Pass 2 collects remaining nodes reachable over `requires | optional` edges (degradedNodes).
 * Hard dominance ALWAYS wins when a node is reachable via both a short optional path and a longer hard path.
 * Uses index-based queue dequeue (no O(V^2) Array.shift) and deterministic step budget.
 */
export function reverseTraverse(
  targetNodeId: string,
  store: GraphStore,
  options?: TraverseOptions,
): {
  hardNodes: Set<string>;
  degradedNodes: Set<string>;
  traversedEdges: Edge[];
  truncated?: boolean;
} {
  if (!options?.maxSteps) {
    const cached = store.getCachedReverseTraversal(targetNodeId);
    if (cached) {
      return cached;
    }
  }

  const maxSteps = options?.maxSteps ?? DEFAULT_MAX_TRAVERSAL_STEPS;
  const hardNodes = new Set<string>();
  const degradedNodes = new Set<string>();
  const traversedEdges: Edge[] = [];
  let steps = 0;
  let truncated = false;

  // Pass 1: requires-only BFS -> hardNodes
  const hardQueue: string[] = [targetNodeId];
  const hardVisited = new Set<string>([targetNodeId]);
  let hHead = 0;

  while (hHead < hardQueue.length) {
    if (steps >= maxSteps) {
      truncated = true;
      break;
    }
    const nodeId = hardQueue[hHead++]!;
    steps++;
    const incoming = store.getIncomingEdges(nodeId);
    for (let i = 0; i < incoming.length; i++) {
      const edge = incoming[i]!;
      if (edge.kind !== 'requires') continue;
      if (edge.from !== targetNodeId) {
        hardNodes.add(edge.from);
      }
      if (!hardVisited.has(edge.from)) {
        hardVisited.add(edge.from);
        hardQueue.push(edge.from);
      }
    }
  }

  // Pass 2: requires | optional BFS -> degradedNodes = reachable \ (hardNodes U {target})
  const optQueue: string[] = [targetNodeId];
  const optVisited = new Set<string>([targetNodeId]);
  let oHead = 0;

  while (oHead < optQueue.length) {
    if (steps >= maxSteps) {
      truncated = true;
      break;
    }
    const nodeId = optQueue[oHead++]!;
    steps++;
    const incoming = store.getIncomingEdges(nodeId);
    for (let i = 0; i < incoming.length; i++) {
      const edge = incoming[i]!;
      if (edge.kind === 'observes') continue;
      traversedEdges.push(edge);
      if (edge.from !== targetNodeId && !hardNodes.has(edge.from)) {
        degradedNodes.add(edge.from);
      }
      if (!optVisited.has(edge.from)) {
        optVisited.add(edge.from);
        optQueue.push(edge.from);
      }
    }
  }

  const result = {
    hardNodes,
    degradedNodes,
    traversedEdges,
    ...(truncated ? { truncated: true } : {}),
  };

  if (!options?.maxSteps) {
    store.setCachedReverseTraversal(targetNodeId, result);
  }

  return result;
}

/**
 * Computes strongly connected components (Tarjan iterative algorithm) over propagating edges
 * in deterministic codepoint order. Never blows call stack on deep graphs.
 */
export function computeSccs(store: GraphStore): StronglyConnectedComponent[] {
  const nodeIds = store
    .getAllNodes()
    .map((n) => n.id)
    .sort(compareCodepoints);
  const indexMap = new Map<string, number>();
  const lowMap = new Map<string, number>();
  const onStack = new Set<string>();
  const sccStack: string[] = [];
  const sccs: StronglyConnectedComponent[] = [];
  let nextIndex = 0;

  interface Frame {
    nodeId: string;
    neighbors: string[];
    ni: number;
  }

  for (const startId of nodeIds) {
    if (indexMap.has(startId)) continue;

    const callStack: Frame[] = [];
    const pushFrame = (nodeId: string) => {
      indexMap.set(nodeId, nextIndex);
      lowMap.set(nodeId, nextIndex);
      nextIndex++;
      sccStack.push(nodeId);
      onStack.add(nodeId);
      const neighbors = store
        .getOutgoingEdges(nodeId)
        .filter((e) => e.kind !== 'observes')
        .map((e) => e.to)
        .sort(compareCodepoints);
      callStack.push({ nodeId, neighbors, ni: 0 });
    };

    pushFrame(startId);

    while (callStack.length > 0) {
      const top = callStack[callStack.length - 1]!;
      if (top.ni < top.neighbors.length) {
        const w = top.neighbors[top.ni++]!;
        if (!indexMap.has(w)) {
          pushFrame(w);
        } else if (onStack.has(w)) {
          const curLow = lowMap.get(top.nodeId)!;
          const wIdx = indexMap.get(w)!;
          if (wIdx < curLow) lowMap.set(top.nodeId, wIdx);
        }
      } else {
        callStack.pop();
        if (callStack.length > 0) {
          const parent = callStack[callStack.length - 1]!;
          const parentLow = lowMap.get(parent.nodeId)!;
          const childLow = lowMap.get(top.nodeId)!;
          if (childLow < parentLow) lowMap.set(parent.nodeId, childLow);
        }

        if (lowMap.get(top.nodeId) === indexMap.get(top.nodeId)) {
          const members: string[] = [];
          while (sccStack.length > 0) {
            const popped = sccStack.pop()!;
            onStack.delete(popped);
            members.push(popped);
            if (popped === top.nodeId) break;
          }
          members.sort(compareCodepoints);
          sccs.push({ id: members[0]!, nodes: members });
        }
      }
    }
  }

  sccs.sort((a, b) => compareCodepoints(a.id, b.id));
  return sccs;
}

/**
 * Computes reverse-graph dominators from leaf components toward entry points
 * using Cooper-Harvey-Kennedy iterative dominator analysis.
 * A node `d` strictly reverse-dominates an entry point `ep` on leaf `s` if every
 * propagating path from `s` up to `ep` passes through `d`.
 * Parallel diamond branches do NOT strictly dominate `ep`.
 */
export function computeReverseDominators(store: GraphStore): ReverseDominatorSummary {
  const cached = store.getCachedDominators();
  if (cached) return cached;

  const allNodes = store.getAllNodes().sort((a, b) => compareCodepoints(a.id, b.id));
  const entryPointIds = new Set<string>();
  for (const n of allNodes) {
    if (n.type === 'endpoint' || n.type === 'cron' || n.type === 'workflow') {
      entryPointIds.add(n.id);
    }
  }
  // Fallback targets if no explicit endpoint/cron/workflow nodes exist (top-level consumers)
  if (entryPointIds.size === 0) {
    for (const n of allNodes) {
      const hasIn = store.getIncomingEdges(n.id).some((e) => e.kind !== 'observes');
      const hasOut = store.getOutgoingEdges(n.id).some((e) => e.kind !== 'observes');
      if (!hasIn && hasOut) {
        entryPointIds.add(n.id);
      }
    }
  }

  const domHardByNode = new Map<string, Set<string>>();
  const domAllByNode = new Map<string, Set<string>>();

  const analyzeSubgraph = (
    allowedKinds: Set<'requires' | 'optional'>,
    targetMap: Map<string, Set<string>>,
  ) => {
    // Identify sink roots (out-degree 0 in allowedKinds forward subgraph) or terminal SCC heads
    const leaves: string[] = [];
    for (const n of allNodes) {
      const hasOut = store
        .getOutgoingEdges(n.id)
        .some((e) => allowedKinds.has(e.kind as 'requires' | 'optional'));
      const hasIn = store
        .getIncomingEdges(n.id)
        .some((e) => allowedKinds.has(e.kind as 'requires' | 'optional'));
      if (!hasOut && hasIn) {
        leaves.push(n.id);
      }
    }

    // If graph consists strictly of cycles with out-edges, add lowest-ID node of any terminal SCC
    if (leaves.length === 0 && allNodes.length > 0) {
      for (const scc of computeSccs(store)) {
        const sccSet = new Set(scc.nodes);
        const exits = scc.nodes.some((nid) =>
          store
            .getOutgoingEdges(nid)
            .some((e) => allowedKinds.has(e.kind as 'requires' | 'optional') && !sccSet.has(e.to)),
        );
        if (!exits) {
          const hasIn = scc.nodes.some((nid) =>
            store
              .getIncomingEdges(nid)
              .some((e) => allowedKinds.has(e.kind as 'requires' | 'optional')),
          );
          if (hasIn) leaves.push(scc.id);
        }
      }
    }

    const maxLeaves = Math.min(leaves.length, 500);
    for (let li = 0; li < maxLeaves; li++) {
      const rootId = leaves[li]!;

      // Iterative postorder traversal on reverse edges from rootId
      const visited = new Set<string>();
      const postOrder: string[] = [];
      interface DfsItem {
        id: string;
        children: string[];
        ci: number;
      }
      const stack: DfsItem[] = [];
      const pushDfs = (id: string) => {
        visited.add(id);
        const children: string[] = [];
        const inc = store.getIncomingEdges(id);
        for (let i = 0; i < inc.length; i++) {
          const e = inc[i]!;
          if (allowedKinds.has(e.kind as 'requires' | 'optional')) {
            children.push(e.from);
          }
        }
        children.sort(compareCodepoints);
        stack.push({ id, children, ci: 0 });
      };
      pushDfs(rootId);
      while (stack.length > 0) {
        const top = stack[stack.length - 1]!;
        if (top.ci < top.children.length) {
          const next = top.children[top.ci++]!;
          if (!visited.has(next)) pushDfs(next);
        } else {
          stack.pop();
          postOrder.push(top.id);
        }
      }

      // Check whether any entry point is reachable from this leaf
      const reachedEps: string[] = [];
      for (const nid of postOrder) {
        if (entryPointIds.has(nid)) reachedEps.push(nid);
      }
      if (reachedEps.length === 0) continue;

      const rpo = postOrder.reverse();
      const n = rpo.length;
      const rpoIdx = new Map<string, number>();
      for (let i = 0; i < n; i++) rpoIdx.set(rpo[i]!, i);

      // Build reverse-subgraph predecessor lists (outgoing in forward graph, i.e. incoming in reverse)
      const preds: number[][] = Array.from({ length: n }, () => []);
      for (let idx = 0; idx < n; idx++) {
        const u = rpo[idx]!;
        const out = store.getOutgoingEdges(u);
        for (let j = 0; j < out.length; j++) {
          const e = out[j]!;
          if (!allowedKinds.has(e.kind as 'requires' | 'optional')) continue;
          const pIdx = rpoIdx.get(e.to);
          if (pIdx !== undefined && pIdx !== idx) {
            preds[idx]!.push(pIdx);
          }
        }
      }

      // Cooper-Harvey-Kennedy iterative idom computation
      const idom = new Int32Array(n).fill(-1);
      idom[0] = 0;

      const intersect = (b1: number, b2: number): number => {
        let f1 = b1;
        let f2 = b2;
        while (f1 !== f2) {
          while (f1 > f2) {
            const next = idom[f1]!;
            if (next === -1 || next === f1) return 0;
            f1 = next;
          }
          while (f2 > f1) {
            const next = idom[f2]!;
            if (next === -1 || next === f2) return 0;
            f2 = next;
          }
        }
        return f1;
      };

      let changed = true;
      let iterGuard = 0;
      while (changed && iterGuard++ < 32) {
        changed = false;
        for (let i = 1; i < n; i++) {
          const pList = preds[i]!;
          let newIdom = -1;
          for (let j = 0; j < pList.length; j++) {
            const p = pList[j]!;
            if (idom[p] !== -1) {
              newIdom = p;
              break;
            }
          }
          if (newIdom === -1) continue;
          for (let j = 0; j < pList.length; j++) {
            const p = pList[j]!;
            if (p !== newIdom && idom[p] !== -1) {
              newIdom = intersect(p, newIdom);
            }
          }
          if (idom[i] !== newIdom) {
            idom[i] = newIdom;
            changed = true;
          }
        }
      }

      // Walk idom chain from each reached entry point to credit strict reverse-dominators
      for (const epId of reachedEps) {
        const epIdx = rpoIdx.get(epId);
        if (epIdx === undefined) continue;
        let cur = idom[epIdx]!;
        const walkGuard = new Set<number>([epIdx]);
        while (cur !== -1 && !walkGuard.has(cur)) {
          walkGuard.add(cur);
          const domNodeId = rpo[cur]!;
          let set = targetMap.get(domNodeId);
          if (!set) {
            set = new Set<string>();
            targetMap.set(domNodeId, set);
          }
          set.add(epId);
          if (cur === 0) break;
          cur = idom[cur]!;
        }
      }
    }
  };

  analyzeSubgraph(new Set(['requires']), domHardByNode);
  analyzeSubgraph(new Set(['requires', 'optional']), domAllByNode);

  const dominatedHard = new Map<string, number>();
  const dominatedAll = new Map<string, number>();
  for (const [nid, set] of domHardByNode) dominatedHard.set(nid, set.size);
  for (const [nid, set] of domAllByNode) dominatedAll.set(nid, set.size);

  const summary = { dominatedHard, dominatedAll };
  store.setCachedDominators(summary);
  return summary;
}
