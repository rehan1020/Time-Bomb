import { AstNode, ParseDiagnostic } from '../types.js';
import { splitLines } from '../lines.js';

export function parseJsTsContent(
  content: string,
  language: 'typescript' | 'javascript',
): { ast: AstNode; diagnostics: ParseDiagnostic[] } {
  const diagnostics: ParseDiagnostic[] = [];
  const { lines } = splitLines(content);
  const children: AstNode[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNum = idx + 1;
    const rawLine = lines[idx] ?? '';
    const trimmed = rawLine.trim();

    if (!trimmed) continue;

    // Single-line comment (TODO/FIXME)
    if (trimmed.startsWith('//')) {
      children.push({
        type: 'comment',
        text: trimmed,
        startPosition: { row: lineNum, column: rawLine.indexOf('//') + 1 },
        endPosition: { row: lineNum, column: rawLine.length + 1 },
        children: [],
      });
      continue;
    }

    // ES Imports
    if (trimmed.startsWith('import ')) {
      const match = trimmed.match(/from\s+['"]([^'"]+)['"]/);
      children.push({
        type: 'import_statement',
        text: trimmed,
        startPosition: { row: lineNum, column: rawLine.indexOf('import') + 1 },
        endPosition: { row: lineNum, column: rawLine.length + 1 },
        children: [],
        attributes: {
          module: match ? match[1] : undefined,
          statement: trimmed,
        },
      });
      continue;
    }

    // CommonJS require
    if (trimmed.includes('require(')) {
      const match = trimmed.match(/require\(\s*['"]([^'"]+)['"]\s*\)/);
      children.push({
        type: 'require_call',
        text: trimmed,
        startPosition: { row: lineNum, column: rawLine.indexOf('require(') + 1 },
        endPosition: { row: lineNum, column: rawLine.length + 1 },
        children: [],
        attributes: {
          module: match ? match[1] : undefined,
        },
      });
    }

    // Class definition
    if (trimmed.startsWith('class ') || trimmed.startsWith('export class ')) {
      const match = trimmed.match(/class\s+([a-zA-Z0-9_]+)/);
      children.push({
        type: 'class_declaration',
        text: trimmed,
        startPosition: { row: lineNum, column: rawLine.indexOf('class') + 1 },
        endPosition: { row: lineNum, column: rawLine.length + 1 },
        children: [],
        attributes: { name: match ? match[1] : undefined },
      });
      continue;
    }

    // Function definition
    if (trimmed.startsWith('function ') || trimmed.startsWith('export function ')) {
      const match = trimmed.match(/function\s+([a-zA-Z0-9_]+)/);
      children.push({
        type: 'function_declaration',
        text: trimmed,
        startPosition: { row: lineNum, column: rawLine.indexOf('function') + 1 },
        endPosition: { row: lineNum, column: rawLine.length + 1 },
        children: [],
        attributes: { name: match ? match[1] : undefined },
      });
      continue;
    }

    // General statement
    children.push({
      type: 'statement',
      text: trimmed,
      startPosition: { row: lineNum, column: rawLine.indexOf(trimmed[0]!) + 1 },
      endPosition: { row: lineNum, column: rawLine.length + 1 },
      children: [],
    });
  }

  const ast: AstNode = {
    type: language === 'typescript' ? 'typescript_program' : 'javascript_program',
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
