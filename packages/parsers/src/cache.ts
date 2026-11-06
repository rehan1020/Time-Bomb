import { ParsedFile } from './types.js';

/**
 * Cache for parsed AST documents, indexed by SHA-256 content hash.
 */
export class ParserCache {
  private readonly map = new Map<string, ParsedFile>();

  public get(contentHash: string): ParsedFile | undefined {
    return this.map.get(contentHash);
  }

  public set(contentHash: string, parsed: ParsedFile): void {
    this.map.set(contentHash, parsed);
  }

  public has(contentHash: string): boolean {
    return this.map.has(contentHash);
  }

  public clear(): void {
    this.map.clear();
  }

  public size(): number {
    return this.map.size;
  }
}
