import { parseDocument, isMap, isSeq, isPair, isScalar } from 'yaml';
import { AstNode, ParseDiagnostic } from '../types.js';
import { splitLines } from '../lines.js';

export function parseYamlContent(content: string): {
  ast: AstNode;
  diagnostics: ParseDiagnostic[];
} {
  const diagnostics: ParseDiagnostic[] = [];

  try {
    const doc = parseDocument(content);

    for (const error of doc.errors) {
      diagnostics.push({
        message: error.message,
        severity: 'error',
        line: error.linePos ? error.linePos[0].line : undefined,
        column: error.linePos ? error.linePos[0].col : undefined,
      });
    }

    const { lines } = splitLines(content);
    const rootNode: AstNode = {
      type: 'yaml_document',
      text: content,
      startPosition: { row: 1, column: 1 },
      endPosition: {
        row: Math.max(1, lines.length),
        column: (lines[lines.length - 1]?.length ?? 0) + 1,
      },
      children: [],
    };

    if (doc.contents) {
      function convertYamlNode(node: unknown): AstNode | null {
        if (!node || typeof node !== 'object') {
          return null;
        }

        if (isPair(node)) {
          const keyNode = convertYamlNode(node.key);
          const valNode = convertYamlNode(node.value);
          const pairChildren: AstNode[] = [];
          if (keyNode) pairChildren.push(keyNode);
          if (valNode) pairChildren.push(valNode);

          return {
            type: 'pair',
            text: String(node.key),
            startPosition: keyNode?.startPosition ?? { row: 1, column: 1 },
            endPosition: valNode?.endPosition ?? { row: 1, column: 1 },
            children: pairChildren,
            attributes: { key: String(node.key) },
          };
        }

        if (isMap(node)) {
          const mapChildren: AstNode[] = [];
          for (const item of node.items) {
            const child = convertYamlNode(item);
            if (child) mapChildren.push(child);
          }
          return {
            type: 'mapping',
            text: '',
            startPosition: { row: 1, column: 1 },
            endPosition: { row: 1, column: 1 },
            children: mapChildren,
          };
        }

        if (isSeq(node)) {
          const seqChildren: AstNode[] = [];
          for (const item of node.items) {
            const child = convertYamlNode(item);
            if (child) seqChildren.push(child);
          }
          return {
            type: 'sequence',
            text: '',
            startPosition: { row: 1, column: 1 },
            endPosition: { row: 1, column: 1 },
            children: seqChildren,
          };
        }

        if (isScalar(node)) {
          return {
            type: 'scalar',
            text: String(node.value),
            startPosition: { row: 1, column: 1 },
            endPosition: { row: 1, column: 1 },
            children: [],
            attributes: { value: node.value },
          };
        }

        return null;
      }

      const parsedContents = convertYamlNode(doc.contents);
      if (parsedContents) {
        rootNode.children.push(parsedContents);
      }
    }

    return { ast: rootNode, diagnostics };
  } catch (err) {
    diagnostics.push({
      message: `Fatal YAML parse error: ${String(err)}`,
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
