import { Node, Edge, TimebombGraph, CURRENT_SCHEMA_VERSION } from '@timebomb/schema';

export class GraphStore {
  private readonly nodes = new Map<string, Node>();
  private readonly outgoing = new Map<string, Edge[]>();
  private readonly incoming = new Map<string, Edge[]>();

  constructor(graph?: TimebombGraph) {
    if (graph) {
      this.load(graph);
    }
  }

  public addNode(node: Node): void {
    if (!this.nodes.has(node.id)) {
      this.nodes.set(node.id, node);
      this.outgoing.set(node.id, []);
      this.incoming.set(node.id, []);
    }
  }

  public addEdge(edge: Edge): void {
    const outList = this.outgoing.get(edge.from) ?? [];
    outList.push(edge);
    this.outgoing.set(edge.from, outList);

    const inList = this.incoming.get(edge.to) ?? [];
    inList.push(edge);
    this.incoming.set(edge.to, inList);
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

  public toGraph(metadata?: Record<string, unknown>): TimebombGraph {
    return {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdAt: new Date().toISOString(),
      nodes: this.getAllNodes().sort((a, b) => a.id.localeCompare(b.id)),
      edges: this.getAllEdges().sort((a, b) =>
        `${a.from}->${a.to}`.localeCompare(`${b.from}->${b.to}`),
      ),
      metadata,
    };
  }

  public load(graph: TimebombGraph): void {
    this.nodes.clear();
    this.outgoing.clear();
    this.incoming.clear();

    for (const node of graph.nodes) {
      this.addNode(node);
    }

    for (const edge of graph.edges) {
      this.addEdge(edge);
    }
  }
}
