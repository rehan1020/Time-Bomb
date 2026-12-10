/**
 * Runtime-agnostic file-system abstraction decoupling core scanning from node:fs
 * for serverless and browser compatibility (ADR 010).
 */
export interface VirtualFileEntry {
  relativePath: string;
  sizeBytes?: number;
}

export interface FileProvider {
  listFiles(): Promise<VirtualFileEntry[]>;
  readFileUtf8(relativePath: string): Promise<string>;
}

export class InMemoryFileProvider implements FileProvider {
  private readonly files = new Map<string, string>();

  constructor(entries: Array<{ path: string; content: string }>) {
    for (const entry of entries) {
      this.files.set(entry.path.replace(/\\/g, '/').replace(/^\.\//, ''), entry.content);
    }
  }

  public async listFiles(): Promise<VirtualFileEntry[]> {
    return Array.from(this.files.entries()).map(([relativePath, content]) => ({
      relativePath,
      sizeBytes: content.length,
    }));
  }

  public async readFileUtf8(relativePath: string): Promise<string> {
    const clean = relativePath.replace(/\\/g, '/').replace(/^\.\//, '');
    const content = this.files.get(clean);
    if (content === undefined) {
      throw new Error(`Virtual file not found: ${clean}`);
    }
    return content;
  }
}
