import { AstNode, ParseDiagnostic } from '../types.js';
import { splitLines } from '../lines.js';

export function parsePythonContent(content: string): {
  ast: AstNode;
  diagnostics: ParseDiagnostic[];
} {
  const diagnostics: ParseDiagnostic[] = [];
  const { lines } = splitLines(content);
  const children: AstNode[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNum = idx + 1;
    const rawLine = lines[idx] ?? '';
    const trimmed = rawLine.trim();

    if (!trimmed) continue;

    // Comments (e.g. # TODO(...), # FIXME(...))
    if (trimmed.startsWith('#')) {
      children.push({
        type: 'comment',
        text: trimmed,
        startPosition: { row: lineNum, column: rawLine.indexOf('#') + 1 },
        endPosition: { row: lineNum, column: rawLine.length + 1 },
        children: [],
      });
      continue;
    }

    // Imports
    if (trimmed.startsWith('import ') || trimmed.startsWith('from ')) {
      children.push({
        type: 'import_statement',
        text: trimmed,
        startPosition: { row: lineNum, column: rawLine.indexOf(trimmed[0]!) + 1 },
        endPosition: { row: lineNum, column: rawLine.length + 1 },
        children: [],
        attributes: { statement: trimmed },
      });
      continue;
    }

    // Function definitions
    if (trimmed.startsWith('def ')) {
      const match = trimmed.match(/^def\s+([a-zA-Z0-9_]+)\s*\((.*)\)/);
      children.push({
        type: 'function_definition',
        text: trimmed,
        startPosition: { row: lineNum, column: rawLine.indexOf('def') + 1 },
        endPosition: { row: lineNum, column: rawLine.length + 1 },
        children: [],
        attributes: {
          name: match ? match[1] : undefined,
          params: match ? match[2] : undefined,
        },
      });
      continue;
    }

    // Generic statement / expression
    children.push({
      type: 'statement',
      text: trimmed,
      startPosition: { row: lineNum, column: rawLine.indexOf(trimmed[0]!) + 1 },
      endPosition: { row: lineNum, column: rawLine.length + 1 },
      children: [],
    });
  }

  const ast: AstNode = {
    type: 'python_module',
    text: content,
    startPosition: { row: 1, column: 1 },
    endPosition: {
      row: Math.max(1, lines.length),
      column: (lines[lines.length - 1]?.length ?? 0) + 1,
    },
    children,
  };

  return { ast, diagnostics };
}
