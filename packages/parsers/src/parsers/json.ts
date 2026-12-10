import { compareCodepoints, stableStringify } from '@timebomb/schema';
import { AstNode, ParseDiagnostic } from '../types.js';
import { splitLines } from '../lines.js';

export function parseJsonContent(content: string): {
  ast: AstNode;
  diagnostics: ParseDiagnostic[];
} {
  const diagnostics: ParseDiagnostic[] = [];
  const { lines } = splitLines(content);

  try {
    const data = JSON.parse(content) as unknown;

    function buildJsonAst(val: unknown): AstNode {
      if (val === null || typeof val !== 'object') {
        return {
          type: 'literal',
          text: stableStringify(val),
          startPosition: { row: 1, column: 1 },
          endPosition: { row: 1, column: 1 },
          children: [],
          attributes: { value: val },
        };
      }

      if (Array.isArray(val)) {
        return {
          type: 'array',
          text: '',
          startPosition: { row: 1, column: 1 },
          endPosition: { row: 1, column: 1 },
          children: val.map((item) => buildJsonAst(item)),
        };
      }

      const objRecord = val as Record<string, unknown>;
      const children: AstNode[] = [];
      const sortedEntries = Object.entries(objRecord).sort(([a], [b]) => compareCodepoints(a, b));

      for (const [key, propVal] of sortedEntries) {
        const valNode = buildJsonAst(propVal);
        children.push({
          type: 'property',
          text: key,
          startPosition: { row: 1, column: 1 },
          endPosition: valNode.endPosition,
          children: [valNode],
          attributes: { key, value: propVal },
        });
      }

      return {
        type: 'object',
        text: '',
        startPosition: { row: 1, column: 1 },
        endPosition: { row: 1, column: 1 },
        children,
      };
    }

    const ast: AstNode = {
      type: 'json_document',
      text: content,
      startPosition: { row: 1, column: 1 },
      endPosition: {
        row: Math.max(1, lines.length),
        column: (lines[lines.length - 1]?.length ?? 0) + 1,
      },
      children: [buildJsonAst(data)],
    };

    return { ast, diagnostics };
  } catch (err) {
    diagnostics.push({
      message: `Invalid JSON: ${String(err)}`,
      severity: 'error',
    });

    return {
      ast: {
        type: 'error',
        text: content,
        startPosition: { row: 1, column: 1 },
        endPosition: { row: 1, column: 1 },
        children: [],
      },
      diagnostics,
    };
  }
}
