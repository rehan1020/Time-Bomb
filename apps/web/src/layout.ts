import { TimebombGraph, Report, Node } from '@timebomb/schema';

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
}

export function computeCascadeLayout(
  graph: TimebombGraph,
  report?: Report,
  options?: { width?: number; height?: number },
): CascadeGraphLayout {
  const width = options?.width ?? 1200;
  const height = options?.height ?? 1200;
  const centerX = width / 2;
  const centerY = height / 2;

  const nodeMap = new Map<string, Node>();
  for (const n of graph.nodes) {
    nodeMap.set(n.id, n);
  }

  // Reach lookup from report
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

  // Adjacency graph
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();

  for (const n of graph.nodes) {
    outgoing.set(n.id, []);
    incoming.set(n.id, []);
  }

  for (const e of graph.edges) {
    outgoing.get(e.from)?.push(e.to);
    incoming.get(e.to)?.push(e.from);
  }

  // Identify entrypoints (hop 0)
  const entryPoints: string[] = [];
  for (const n of graph.nodes) {
    if (
      n.type === 'endpoint' ||
      n.type === 'cron' ||
      n.type === 'workflow' ||
      (incoming.get(n.id)?.length === 0 && outgoing.get(n.id)!.length > 0)
    ) {
      entryPoints.push(n.id);
    }
  }

  // If no natural entrypoints found, pick first node
  if (entryPoints.length === 0 && graph.nodes.length > 0) {
    entryPoints.push(graph.nodes[0]!.id);
  }

  // Compute hop levels via BFS from entrypoints
  const hops = new Map<string, number>();
  const queue: Array<{ id: string; hop: number }> = [];

  for (const ep of entryPoints) {
    hops.set(ep, 0);
    queue.push({ id: ep, hop: 0 });
  }

  while (queue.length > 0) {
    const { id, hop } = queue.shift()!;
    const nextHops = outgoing.get(id) ?? [];
    for (const nextId of nextHops) {
      if (!hops.has(nextId)) {
        hops.set(nextId, hop + 1);
        queue.push({ id: nextId, hop: hop + 1 });
      }
    }
  }

  // Any remaining disconnected nodes get hop max+1
  let maxHop = 0;
  for (const h of hops.values()) {
    if (h > maxHop) maxHop = h;
  }

  for (const n of graph.nodes) {
    if (!hops.has(n.id)) {
      hops.set(n.id, maxHop + 1);
    }
  }
  if (hops.size > 0) {
    maxHop = Math.max(...Array.from(hops.values()));
  }

  // Group nodes by hop ring
  const ringNodes = new Map<number, Node[]>();
  for (let h = 0; h <= maxHop; h++) {
    ringNodes.set(h, []);
  }

  for (const n of graph.nodes) {
    const h = hops.get(n.id) ?? 0;
    ringNodes.get(h)?.push(n);
  }

  // Compute ring radii
  const minRadius = 80;
  const maxRadius = Math.min(width, height) / 2 - 80;
  const radiusStep = maxHop > 0 ? (maxRadius - minRadius) / maxHop : 0;
  const ringRadii: number[] = [];

  for (let h = 0; h <= maxHop; h++) {
    ringRadii.push(minRadius + h * radiusStep);
  }

  // Position nodes radially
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

      let color = '#94a3b8'; // Default slate
      if (urgentNodeSet.has(node.id)) {
        color = '#f43f5e'; // Red (urgent finding)
      } else if (findingNodeSet.has(node.id)) {
        color = '#fb923c'; // Orange (finding)
      } else if (h === 0) {
        color = '#38bdf8'; // Cyan (entrypoint)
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

  // Layout edges
  const layoutEdges: LayoutEdge[] = [];
  for (const e of graph.edges) {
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
  };
}
