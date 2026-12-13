import { TimebombGraph, Report, Node, compareCodepoints } from '@rehan-shashi/timebomb-schema';

export interface LayoutNode {
  id: string;
  label: string;
  type: string;
  hop: number;
  x: number;
  y: number;
  radius: number;
  color: string;
  reach: number;
  hasFinding: boolean;
  raw: Node;
}

export interface LayoutEdge {
  from: string;
  to: string;
  kind: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

export interface CascadeGraphLayout {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  maxHop: number;
  ringRadii: number[];
  truncated: boolean;
  totalNodes: number;
}

export function computeCascadeLayout(
  graph: TimebombGraph,
  report?: Report,
  options?: { width?: number; height?: number; maxDisplayNodes?: number },
): CascadeGraphLayout {
  const width = options?.width ?? 1200;
  const height = options?.height ?? 1200;
  const maxDisplayNodes = options?.maxDisplayNodes ?? 500;
  const centerX = width / 2;
  const centerY = height / 2;

  const reachMap = new Map<string, number>();
  const findingNodeSet = new Set<string>();
  const urgentNodeSet = new Set<string>();

  if (report) {
    if (report.impacts) {
      for (const imp of report.impacts) {
        if (imp.nodeId) {
          reachMap.set(imp.nodeId, imp.hardReach + imp.degradedReach);
        }
      }
    }
    for (const f of report.findings) {
      findingNodeSet.add(f.nodeId);
      if (f.daysRemaining !== null && f.daysRemaining <= 30) {
        urgentNodeSet.add(f.nodeId);
      }
    }
  }

  // Deterministically cap large 100k+ graphs to top-N priority nodes cleanly
  const totalNodes = graph.nodes.length;
  const truncated = totalNodes > maxDisplayNodes;
  const displayNodes = truncated
    ? [...graph.nodes]
        .sort((a, b) => {
          const fa = findingNodeSet.has(a.id) ? 1 : 0;
          const fb = findingNodeSet.has(b.id) ? 1 : 0;
          if (fb !== fa) return fb - fa;
          const ra = reachMap.get(a.id) ?? 0;
          const rb = reachMap.get(b.id) ?? 0;
          if (rb !== ra) return rb - ra;
          return compareCodepoints(a.id, b.id);
        })
        .slice(0, maxDisplayNodes)
    : [...graph.nodes].sort((a, b) => compareCodepoints(a.id, b.id));

  const keptIds = new Set(displayNodes.map((n) => n.id));
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();

  for (const n of displayNodes) {
    outgoing.set(n.id, []);
    incoming.set(n.id, []);
  }

  for (const e of graph.edges) {
    if (!keptIds.has(e.from) || !keptIds.has(e.to)) continue;
    outgoing.get(e.from)?.push(e.to);
    incoming.get(e.to)?.push(e.from);
  }

  // Identify entrypoints (hop 0)
  const entryPoints: string[] = [];
  for (const n of displayNodes) {
    if (
      n.type === 'endpoint' ||
      n.type === 'cron' ||
      n.type === 'workflow' ||
      (incoming.get(n.id)?.length === 0 && outgoing.get(n.id)!.length > 0)
    ) {
      entryPoints.push(n.id);
    }
  }

  if (entryPoints.length === 0 && displayNodes.length > 0) {
    entryPoints.push(displayNodes[0]!.id);
  }

  // Compute hop levels via index-pointer BFS
  const hops = new Map<string, number>();
  const queue: Array<{ id: string; hop: number }> = [];

  for (const ep of entryPoints) {
    hops.set(ep, 0);
    queue.push({ id: ep, hop: 0 });
  }

  let head = 0;
  while (head < queue.length) {
    const { id, hop } = queue[head++]!;
    const nextHops = outgoing.get(id) ?? [];
    for (const nextId of nextHops) {
      if (!hops.has(nextId)) {
        hops.set(nextId, hop + 1);
        queue.push({ id: nextId, hop: hop + 1 });
      }
    }
  }

  let maxHop = 0;
  for (const h of hops.values()) {
    if (h > maxHop) maxHop = h;
  }
  for (const n of displayNodes) {
    if (!hops.has(n.id)) {
      hops.set(n.id, maxHop + 1);
    }
  }
  if (hops.size > 0) {
    maxHop = Math.max(...Array.from(hops.values()));
  }

  const ringNodes = new Map<number, Node[]>();
  for (let h = 0; h <= maxHop; h++) {
    ringNodes.set(h, []);
  }
  for (const n of displayNodes) {
    const h = hops.get(n.id) ?? 0;
    ringNodes.get(h)?.push(n);
  }

  const minRadius = 80;
  const maxRadius = Math.min(width, height) / 2 - 80;
  const radiusStep = maxHop > 0 ? (maxRadius - minRadius) / maxHop : 0;
  const ringRadii: number[] = [];

  for (let h = 0; h <= maxHop; h++) {
    ringRadii.push(minRadius + h * radiusStep);
  }

  const layoutNodes: LayoutNode[] = [];
  const coordMap = new Map<string, { x: number; y: number }>();

  for (let h = 0; h <= maxHop; h++) {
    const nodesInRing = ringNodes.get(h) ?? [];
    const radius = ringRadii[h] ?? minRadius;
    const count = nodesInRing.length;

    nodesInRing.forEach((node, idx) => {
      const angle = count === 1 ? 0 : (2 * Math.PI * idx) / count;
      const x = Math.round(centerX + radius * Math.cos(angle));
      const y = Math.round(centerY + radius * Math.sin(angle));
      coordMap.set(node.id, { x, y });

      const reach = reachMap.get(node.id) ?? 0;
      const nodeRadius = Math.min(36, Math.max(10, 8 + Math.round(Math.sqrt(reach) * 5)));

      let color = '#94a3b8';
      if (urgentNodeSet.has(node.id)) {
        color = '#f43f5e';
      } else if (findingNodeSet.has(node.id)) {
        color = '#fb923c';
      } else if (h === 0) {
        color = '#38bdf8';
      }

      layoutNodes.push({
        id: node.id,
        label: node.label,
        type: node.type,
        hop: h,
        x,
        y,
        radius: nodeRadius,
        color,
        reach,
        hasFinding: findingNodeSet.has(node.id),
        raw: node,
      });
    });
  }

  const layoutEdges: LayoutEdge[] = [];
  for (const e of graph.edges) {
    if (!keptIds.has(e.from) || !keptIds.has(e.to)) continue;
    const fromCoord = coordMap.get(e.from);
    const toCoord = coordMap.get(e.to);
    if (fromCoord && toCoord) {
      layoutEdges.push({
        from: e.from,
        to: e.to,
        kind: e.kind,
        fromX: fromCoord.x,
        fromY: fromCoord.y,
        toX: toCoord.x,
        toY: toCoord.y,
      });
    }
  }

  return {
    nodes: layoutNodes,
    edges: layoutEdges,
    maxHop,
    ringRadii,
    truncated,
    totalNodes,
  };
}
