import { createHash } from 'node:crypto';
import { canonicalizeRepoPath } from '@rehan-shashi/timebomb-schema';
import { ParsedFile, ParseDiagnostic } from './types.js';
import { detectLanguage } from './detect.js';
import { ParserCache } from './cache.js';
import { stripBom, splitLines } from './lines.js';
import { parseYamlContent } from './parsers/yaml.js';
import { parseJsonContent } from './parsers/json.js';
import { parseDockerfileContent } from './parsers/dockerfile.js';
import { parsePythonContent } from './parsers/python.js';
import { parseJsTsContent } from './parsers/code.js';

export interface ParseOptions {
  cache?: ParserCache;
  maxLines?: number;
  maxBytes?: number;
  relativePath?: string;
}

/**
 * Parses a file into a structured AST with diagnostics using deterministic work budgets (DET-2).
 * Never throws on malformed syntax (fails soft).
 * Caches results when a ParserCache is provided.
 */
export function parseFile(filePath: string, content: string, options?: ParseOptions): ParsedFile {
  const { text: normalizedContent } = stripBom(content);
  const contentHash = createHash('sha256').update(normalizedContent).digest('hex');

  if (options?.cache) {
    const cached = options.cache.get(contentHash);
    if (cached) {
      return cached;
    }
  }

  const language = detectLanguage(filePath);
  let resultAst = {
    type: 'raw_file',
    text: normalizedContent,
    startPosition: { row: 1, column: 1 },
    endPosition: { row: 1, column: 1 },
    children: [] as ParsedFile['ast']['children'],
  };
  let diagnostics: ParseDiagnostic[] = [];

  const maxLines = options?.maxLines ?? 100000;
  const maxBytes = options?.maxBytes ?? 2 * 1024 * 1024;

  try {
    const lineCount = splitLines(normalizedContent).lines.length;
    if (Buffer.byteLength(normalizedContent, 'utf-8') > maxBytes || lineCount > maxLines) {
      diagnostics.push({
        message: `File exceeds deterministic parse budget (lines=${lineCount}/${maxLines}, maxBytes=${maxBytes})`,
        severity: 'warning',
      });
    } else {
      switch (language) {
        case 'yaml': {
          const res = parseYamlContent(normalizedContent);
          resultAst = res.ast;
          diagnostics = res.diagnostics;
          break;
        }
        case 'json': {
          const res = parseJsonContent(normalizedContent, options?.relativePath ?? filePath);
          resultAst = res.ast;
          diagnostics = res.diagnostics;
          break;
        }
        case 'dockerfile': {
          const res = parseDockerfileContent(normalizedContent);
          resultAst = res.ast;
          diagnostics = res.diagnostics;
          break;
        }
        case 'python': {
          const res = parsePythonContent(normalizedContent);
          resultAst = res.ast;
          diagnostics = res.diagnostics;
          break;
        }
        case 'typescript':
        case 'javascript': {
          const res = parseJsTsContent(normalizedContent, language);
          resultAst = res.ast;
          diagnostics = res.diagnostics;
          break;
        }
        default: {
          // Unknown or plain text files
          resultAst = {
            type: 'text_file',
            text: normalizedContent,
            startPosition: { row: 1, column: 1 },
            endPosition: { row: 1, column: 1 },
            children: [],
          };
          break;
        }
      }
    }
  } catch (err) {
    diagnostics.push({
      message: `Parse execution failed: ${String(err)}`,
      severity: 'error',
    });
  }

  const relPath = canonicalizeRepoPath(options?.relativePath ?? filePath);

  const parsedFile: ParsedFile = {
    path: relPath,
    relativePath: relPath,
    language,
    content: normalizedContent,
    contentHash,
    ast: resultAst,
    diagnostics,
  };

  if (options?.cache) {
    options.cache.set(contentHash, parsedFile);
  }

  return parsedFile;
}
