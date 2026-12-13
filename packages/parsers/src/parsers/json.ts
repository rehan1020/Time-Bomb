import { compareCodepoints, stableStringify } from '@rehan-shashi/timebomb-schema';
import { AstNode, ParseDiagnostic } from '../types.js';
import { splitLines } from '../lines.js';

function stripJsoncCommentsAndTrailingCommas(raw: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  let i = 0;

  while (i < raw.length) {
    const ch = raw[i]!;
    const next = raw[i + 1];

    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      i++;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      i++;
      continue;
    }

    if (ch === '/' && next === '/') {
      while (i < raw.length && raw[i] !== '\n') i++;
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < raw.length && !(raw[i] === '*' && raw[i + 1] === '/')) {
        if (raw[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
      continue;
    }

    out += ch;
    i++;
  }

  // Strip trailing commas before } or ] outside strings
  return out.replace(/,\s*([}\]])/g, '$1');
}

function findDuplicateJsonKeys(text: string): Array<{ key: string; line: number }> {
  const duplicates: Array<{ key: string; line: number }> = [];
  const stack: Array<{ type: 'obj' | 'arr'; keys: Set<string>; expectingKey: boolean }> = [];

  let i = 0;
  let line = 1;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === '\n') {
      line++;
      i++;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++;
      continue;
    }
    if (ch === '{') {
      stack.push({ type: 'obj', keys: new Set(), expectingKey: true });
      i++;
      continue;
    }
    if (ch === '}') {
      stack.pop();
      i++;
      continue;
    }
    if (ch === '[') {
      stack.push({ type: 'arr', keys: new Set(), expectingKey: false });
      i++;
      continue;
    }
    if (ch === ']') {
      stack.pop();
      i++;
      continue;
    }
    if (ch === ',') {
      const top = stack[stack.length - 1];
      if (top && top.type === 'obj') top.expectingKey = true;
      i++;
      continue;
    }
    if (ch === ':') {
      const top = stack[stack.length - 1];
      if (top && top.type === 'obj') top.expectingKey = false;
      i++;
      continue;
    }
    if (ch === '"') {
      let str = '';
      i++;
      while (i < text.length) {
        const sc = text[i]!;
        if (sc === '\\' && i + 1 < text.length) {
          str += text[i + 1]!;
          i += 2;
          continue;
        }
        if (sc === '"') {
          i++;
          break;
        }
        str += sc;
        i++;
      }
      // Look ahead for ':'
      let j = i;
      while (
        j < text.length &&
        (text[j] === ' ' || text[j] === '\t' || text[j] === '\r' || text[j] === '\n')
      ) {
        j++;
      }
      const top = stack[stack.length - 1];
      if (top && top.type === 'obj' && top.expectingKey && text[j] === ':') {
        if (top.keys.has(str)) {
          duplicates.push({ key: str, line });
        } else {
          top.keys.add(str);
        }
      }
      continue;
    }
    i++;
  }
  return duplicates;
}

export function isJsoncPath(filePath?: string): boolean {
  if (!filePath) return false;
  const lower = filePath.toLowerCase();
  const base = lower.split('/').pop() ?? lower;
  return (
    lower.endsWith('.jsonc') ||
    base === 'tsconfig.json' ||
    base === 'jsconfig.json' ||
    base === 'devcontainer.json' ||
    lower.includes('.vscode/') ||
    lower.includes('.devcontainer/')
  );
}

export function parseJsonValue(
  content: string,
  filePath?: string,
): { value: unknown; error?: string } {
  const parseText = isJsoncPath(filePath) ? stripJsoncCommentsAndTrailingCommas(content) : content;
  try {
    return { value: JSON.parse(parseText) as unknown };
  } catch (err) {
    return { value: undefined, error: String(err) };
  }
}

export function parseJsonContent(
  content: string,
  filePath?: string,
): {
  ast: AstNode;
  diagnostics: ParseDiagnostic[];
} {
  const diagnostics: ParseDiagnostic[] = [];
  const { lines } = splitLines(content);

  const parseText = isJsoncPath(filePath) ? stripJsoncCommentsAndTrailingCommas(content) : content;

  for (const dup of findDuplicateJsonKeys(parseText)) {
    diagnostics.push({
      message: `Duplicate JSON key "${dup.key}" at line ${dup.line}`,
      severity: 'warning',
      line: dup.line,
    });
  }

  try {
    const data = JSON.parse(parseText) as unknown;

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
