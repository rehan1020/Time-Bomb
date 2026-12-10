import { AstNode, ParseDiagnostic } from '../types.js';
import { splitLines } from '../lines.js';

export function parseDockerfileContent(content: string): {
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

    if (!trimmed || trimmed.startsWith('#')) {
      if (trimmed.startsWith('#')) {
        children.push({
          type: 'comment',
          text: trimmed,
          startPosition: { row: lineNum, column: rawLine.indexOf('#') + 1 },
          endPosition: { row: lineNum, column: rawLine.length + 1 },
          children: [],
        });
      }
      continue;
    }

    const firstSpace = trimmed.indexOf(' ');
    const instruction = (firstSpace === -1 ? trimmed : trimmed.slice(0, firstSpace)).toUpperCase();
    const args = firstSpace === -1 ? '' : trimmed.slice(firstSpace + 1).trim();

    children.push({
      type: 'dockerfile_instruction',
      text: trimmed,
      startPosition: { row: lineNum, column: rawLine.indexOf(instruction) + 1 },
      endPosition: { row: lineNum, column: rawLine.length + 1 },
      children: [],
      attributes: {
        instruction,
        arguments: args,
      },
    });
  }

  const ast: AstNode = {
    type: 'dockerfile',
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
