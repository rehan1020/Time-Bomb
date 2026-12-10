import {
  parseAllDocuments,
  LineCounter,
  isMap,
  isSeq,
  isPair,
  isScalar,
  isAlias,
  type Document,
} from 'yaml';
import { AstNode, ParseDiagnostic } from '../types.js';
import { splitLines } from '../lines.js';

const SAFE_CORE_TAGS = new Set([
  'tag:yaml.org,2002:str',
  'tag:yaml.org,2002:int',
  'tag:yaml.org,2002:float',
  'tag:yaml.org,2002:bool',
  'tag:yaml.org,2002:null',
  'tag:yaml.org,2002:seq',
  'tag:yaml.org,2002:map',
  'tag:yaml.org,2002:merge',
]);

export interface SafeYamlResult {
  docs: Document[];
  lineCounter: LineCounter;
  diagnostics: ParseDiagnostic[];
}

/**
 * Safely parses YAML documents with:
 * - Zero custom object instantiation tags (!!python/object, !!js/function rejected)
 * - Deterministic alias count & visited-node expansion budget (billion laughs defense)
 * - Duplicate key diagnostics (uniqueKeys: true)
 */
export function safeParseYamlDocuments(
  content: string,
  options: { maxAliasCount?: number; maxAstNodes?: number } = {},
): SafeYamlResult {
  const diagnostics: ParseDiagnostic[] = [];
  const lc = new LineCounter();
  const maxAliasCount = options.maxAliasCount ?? 50;
  const maxAstNodes = options.maxAstNodes ?? 10000;

  // Quick static check for explicit unsafe tags before CST/AST walk
  const { lines } = splitLines(content);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const unsafeMatch = line.match(/(!![a-zA-Z0-9_/.-]+|!<[^>]+>)/);
    if (unsafeMatch) {
      const rawTag = unsafeMatch[1]!;
      if (
        !['!!str', '!!int', '!!float', '!!bool', '!!null', '!!seq', '!!map', '!!merge'].includes(
          rawTag,
        )
      ) {
        diagnostics.push({
          message: `Unsafe YAML tag "${rawTag}" rejected without instantiation`,
          severity: 'warning',
          line: i + 1,
        });
      }
    }
  }

  // Alias bomb quick bound check: count alias dereferences against budget
  const aliasRefs = content.match(/(?:^|[\s,[{:])\*[A-Za-z0-9_-]+/g);
  if (aliasRefs && aliasRefs.length > maxAliasCount) {
    diagnostics.push({
      message: `YAML alias count (${aliasRefs.length}) exceeds deterministic alias budget (${maxAliasCount})`,
      severity: 'warning',
      line: 1,
    });
    return { docs: [], lineCounter: lc, diagnostics };
  }

  let docs: Document[] = [];
  try {
    docs = parseAllDocuments(content, {
      lineCounter: lc,
      customTags: [],
      uniqueKeys: true,
      merge: true,
    });
  } catch (err) {
    diagnostics.push({
      message: `YAML parse aborted: ${err instanceof Error ? err.message : String(err)}`,
      severity: 'error',
      line: 1,
    });
    return { docs: [], lineCounter: lc, diagnostics };
  }

  // Check per-document errors (duplicate keys, unresolved tags) and deterministic node/alias depth budget
  let totalVisited = 0;
  const checkNodeSafety = (node: unknown, depth: number): boolean => {
    if (!node || typeof node !== 'object') return true;
    totalVisited++;
    if (totalVisited > maxAstNodes || depth > 64) {
      diagnostics.push({
        message: `YAML AST expansion budget exceeded (nodes=${totalVisited}, depth=${depth})`,
        severity: 'warning',
        line: 1,
      });
      return false;
    }

    const maybeTagged = node as { tag?: string };
    if (maybeTagged.tag && !SAFE_CORE_TAGS.has(maybeTagged.tag)) {
      diagnostics.push({
        message: `Unsafe or unknown YAML tag "${maybeTagged.tag}" treated as opaque`,
        severity: 'warning',
        line: 1,
      });
    }

    if (isAlias(node)) return true;
    if (isPair(node)) {
      return checkNodeSafety(node.key, depth + 1) && checkNodeSafety(node.value, depth + 1);
    }
    if (isMap(node) || isSeq(node)) {
      for (const item of node.items) {
        if (!checkNodeSafety(item, depth + 1)) return false;
      }
    }
    return true;
  };

  for (const doc of docs) {
    for (const error of doc.errors) {
      const msg = /duplicate|unique/i.test(error.message)
        ? `Duplicate YAML key detected: ${error.message}`
        : error.message;
      diagnostics.push({
        message: msg,
        severity: 'error',
        line: error.linePos ? error.linePos[0].line : undefined,
        column: error.linePos ? error.linePos[0].col : undefined,
      });
    }
    for (const warn of doc.warnings) {
      diagnostics.push({
        message: warn.message,
        severity: 'warning',
        line: warn.linePos ? warn.linePos[0].line : undefined,
      });
    }
    if (doc.contents) {
      checkNodeSafety(doc.contents, 0);
    }
  }

  // Detect alias fan-out multiplier (billion-laughs anchor chains like *a referenced many times across nested levels)
  const anchorsPerLine = new Map<string, number>();
  for (const line of lines) {
    const defM = line.match(/&([A-Za-z0-9_-]+)/);
    const refMatches = line.match(/\*([A-Za-z0-9_-]+)/g) ?? [];
    if (defM && refMatches.length > 1) {
      let fan = refMatches.length;
      for (const rm of refMatches) {
        const refName = rm.slice(1);
        fan = Math.min(1_000_000_000, fan * (anchorsPerLine.get(refName) ?? 1));
      }
      anchorsPerLine.set(defM[1]!, fan);
      if (fan > maxAstNodes) {
        diagnostics.push({
          message: `YAML alias expansion budget exceeded (multiplicative anchor expansion ~${fan} > ${maxAstNodes})`,
          severity: 'warning',
          line: 1,
        });
        return { docs: [], lineCounter: lc, diagnostics };
      }
    }
  }

  return { docs, lineCounter: lc, diagnostics };
}

export function parseYamlContent(content: string): {
  ast: AstNode;
  diagnostics: ParseDiagnostic[];
} {
  const { docs, lineCounter, diagnostics } = safeParseYamlDocuments(content);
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

  let convertedCount = 0;
  function convertYamlNode(node: unknown, depth = 0): AstNode | null {
    if (!node || typeof node !== 'object' || convertedCount > 10000 || depth > 64) {
      return null;
    }
    convertedCount++;

    const linePos = (r: [number, number, number] | null | undefined) =>
      r ? lineCounter.linePos(r[0]) : { line: 1, col: 1 };

    if (isPair(node)) {
      const keyNode = convertYamlNode(node.key, depth + 1);
      const valNode = convertYamlNode(node.value, depth + 1);
      const pairChildren: AstNode[] = [];
      if (keyNode) pairChildren.push(keyNode);
      if (valNode) pairChildren.push(valNode);
      return {
        type: 'pair',
        text: isScalar(node.key) ? String(node.key.value) : '',
        startPosition: keyNode?.startPosition ?? { row: 1, column: 1 },
        endPosition: valNode?.endPosition ?? { row: 1, column: 1 },
        children: pairChildren,
        attributes: { key: isScalar(node.key) ? String(node.key.value) : '' },
      };
    }

    if (isMap(node)) {
      const mapChildren: AstNode[] = [];
      for (const item of node.items) {
        const child = convertYamlNode(item, depth + 1);
        if (child) mapChildren.push(child);
      }
      const pos = linePos(node.range);
      return {
        type: 'mapping',
        text: '',
        startPosition: { row: pos.line, column: pos.col },
        endPosition: { row: pos.line, column: pos.col },
        children: mapChildren,
      };
    }

    if (isSeq(node)) {
      const seqChildren: AstNode[] = [];
      for (const item of node.items) {
        const child = convertYamlNode(item, depth + 1);
        if (child) seqChildren.push(child);
      }
      const pos = linePos(node.range);
      return {
        type: 'sequence',
        text: '',
        startPosition: { row: pos.line, column: pos.col },
        endPosition: { row: pos.line, column: pos.col },
        children: seqChildren,
      };
    }

    if (isScalar(node)) {
      const pos = linePos(node.range);
      return {
        type: 'scalar',
        text: String(node.value),
        startPosition: { row: pos.line, column: pos.col },
        endPosition: { row: pos.line, column: pos.col },
        children: [],
        attributes: { value: node.value },
      };
    }

    return null;
  }

  for (const doc of docs) {
    if (doc.contents) {
      const converted = convertYamlNode(doc.contents, 0);
      if (converted) rootNode.children.push(converted);
    }
  }

  return { ast: rootNode, diagnostics };
}
