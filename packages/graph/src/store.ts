import {
  Node,
  Edge,
  TimebombGraph,
  CURRENT_SCHEMA_VERSION,
  compareCodepoints,
} from '@rehan-shashi/timebomb-schema';

export interface ReverseTraversalEntry {
  hardNodes: Set<string>;
  degradedNodes: Set<string>;
  traversedEdges: Edge[];
  truncated?: boolean;
}

export interface ReverseDominatorSummary {
  dominatedHard: Map<string, number>;
  dominatedAll: Map<string, number>;
}

export class GraphStore {
  private readonly nodes = new Map<string, Node>();
  private readonly outgoing = new Map<string, Edge[]>();
  private readonly incoming = new Map<string, Edge[]>();
  private readonly reverseCache = new Map<string, ReverseTraversalEntry>();
  private dominatorCache?: ReverseDominatorSummary;

  constructor(graph?: TimebombGraph) {
    if (graph) {
      this.load(graph);
    }
  }

  private invalidateCaches(): void {
    this.reverseCache.clear();
    this.dominatorCache = undefined;
  }

  public getCachedReverseTraversal(targetNodeId: string): ReverseTraversalEntry | undefined {
    return this.reverseCache.get(targetNodeId);
  }

  public setCachedReverseTraversal(targetNodeId: string, entry: ReverseTraversalEntry): void {
    this.reverseCache.set(targetNodeId, entry);
  }

  public getCachedDominators(): ReverseDominatorSummary | undefined {
    return this.dominatorCache;
  }

  public setCachedDominators(summary: ReverseDominatorSummary): void {
    this.dominatorCache = summary;
  }

  public addNode(node: Node): void {
    if (!this.nodes.has(node.id)) {
      this.nodes.set(node.id, node);
      this.outgoing.set(node.id, []);
      this.incoming.set(node.id, []);
      this.invalidateCaches();
    }
  }

  public addEdge(edge: Edge): void {
    const outList = this.outgoing.get(edge.from) ?? [];
    outList.push(edge);
    this.outgoing.set(edge.from, outList);

    const inList = this.incoming.get(edge.to) ?? [];
    inList.push(edge);
    this.incoming.set(edge.to, inList);
    this.invalidateCaches();
  }

  public getNode(id: string): Node | undefined {
    return this.nodes.get(id);
  }

  public getOutgoingEdges(nodeId: string): Edge[] {
    return this.outgoing.get(nodeId) ?? [];
  }

  public getIncomingEdges(nodeId: string): Edge[] {
    return this.incoming.get(nodeId) ?? [];
  }

  public getAllNodes(): Node[] {
    return Array.from(this.nodes.values());
  }

  public getAllEdges(): Edge[] {
    const edges: Edge[] = [];
    for (const list of this.outgoing.values()) {
      edges.push(...list);
    }
    return edges;
  }

  public nodeCount(): number {
    return this.nodes.size;
  }

  public edgeCount(): number {
    let count = 0;
    for (const list of this.outgoing.values()) {
      count += list.length;
    }
    return count;
  }

  /**
   * Deterministically truncates nodes and edges beyond maxNodes / maxEdges (DET-2).
   */
  public truncateDeterministic(
    maxNodes: number,
    maxEdges: number,
  ): { truncated: boolean; droppedNodes: number; droppedEdges: number } {
    const totalNodes = this.nodes.size;
    const totalEdges = this.edgeCount();

    if (totalNodes <= maxNodes && totalEdges <= maxEdges) {
      return { truncated: false, droppedNodes: 0, droppedEdges: 0 };
    }

    const sortedNodes = this.getAllNodes().sort((a, b) => compareCodepoints(a.id, b.id));
    const keptNodes = sortedNodes.slice(0, Math.max(0, maxNodes));
    const keptIds = new Set(keptNodes.map((n) => n.id));

    const validEdges = this.getAllEdges()
      .filter((e) => keptIds.has(e.from) && keptIds.has(e.to))
      .sort((a, b) =>
        compareCodepoints(`${a.from}->${a.to}:${a.kind}`, `${b.from}->${b.to}:${b.kind}`),
      );
    const keptEdges = validEdges.slice(0, Math.max(0, maxEdges));

    this.nodes.clear();
    this.outgoing.clear();
    this.incoming.clear();
    this.invalidateCaches();

    for (const node of keptNodes) {
      this.nodes.set(node.id, node);
      this.outgoing.set(node.id, []);
      this.incoming.set(node.id, []);
    }
    for (const edge of keptEdges) {
      const outList = this.outgoing.get(edge.from) ?? [];
      outList.push(edge);
      this.outgoing.set(edge.from, outList);

      const inList = this.incoming.get(edge.to) ?? [];
      inList.push(edge);
      this.incoming.set(edge.to, inList);
    }

    return {
      truncated: true,
      droppedNodes: Math.max(0, totalNodes - keptNodes.length),
      droppedEdges: Math.max(0, totalEdges - keptEdges.length),
    };
  }

  public toGraph(metadata?: Record<string, unknown>, createdAt?: string): TimebombGraph {
    const graph: TimebombGraph = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      nodes: this.getAllNodes().sort((a, b) => compareCodepoints(a.id, b.id)),
      edges: this.getAllEdges().sort((a, b) => {
        const keyA = `${a.from}->${a.to}:${a.kind}`;
        const keyB = `${b.from}->${b.to}:${b.kind}`;
        return compareCodepoints(keyA, keyB);
      }),
      metadata,
    };
    if (createdAt) {
      graph.createdAt = createdAt;
    }
    return graph;
  }

  public load(graph: TimebombGraph): void {
    this.nodes.clear();
    this.outgoing.clear();
    this.incoming.clear();
    this.invalidateCaches();

    for (const node of graph.nodes) {
      this.nodes.set(node.id, node);
      this.outgoing.set(node.id, []);
      this.incoming.set(node.id, []);
    }

    for (const edge of graph.edges) {
      const outList = this.outgoing.get(edge.from) ?? [];
      outList.push(edge);
      this.outgoing.set(edge.from, outList);

      const inList = this.incoming.get(edge.to) ?? [];
      inList.push(edge);
      this.incoming.set(edge.to, inList);
    }
  }
}
