export type Language =
  'typescript' | 'javascript' | 'python' | 'yaml' | 'dockerfile' | 'json' | 'unknown';

export interface Position {
  row: number;
  column: number;
}

export interface AstNode {
  type: string;
  text: string;
  startPosition: Position;
  endPosition: Position;
  children: AstNode[];
  attributes?: Record<string, unknown>;
}

export interface ParseDiagnostic {
  message: string;
  severity: 'error' | 'warning' | 'info';
  line?: number;
  column?: number;
}

export interface ParsedFile {
  path: string;
  relativePath?: string;
  language: Language;
  content: string;
  contentHash: string;
  ast: AstNode;
  diagnostics: ParseDiagnostic[];
}
