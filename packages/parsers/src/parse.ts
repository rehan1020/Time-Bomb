import { createHash } from 'node:crypto';
import { ParsedFile, ParseDiagnostic } from './types.js';
import { detectLanguage } from './detect.js';
import { ParserCache } from './cache.js';
import { parseYamlContent } from './parsers/yaml.js';
import { parseJsonContent } from './parsers/json.js';
import { parseDockerfileContent } from './parsers/dockerfile.js';
import { parsePythonContent } from './parsers/python.js';
import { parseJsTsContent } from './parsers/code.js';

export interface ParseOptions {
  cache?: ParserCache;
  timeoutMs?: number;
  relativePath?: string;
}

/**
 * Parses a file into a structured AST with diagnostics.
 * Never throws on malformed syntax (fails soft).
 * Caches results when a ParserCache is provided.
 */
export function parseFile(filePath: string, content: string, options?: ParseOptions): ParsedFile {
  const contentHash = createHash('sha256').update(content).digest('hex');

  if (options?.cache) {
    const cached = options.cache.get(contentHash);
    if (cached) {
      return cached;
    }
  }

  const language = detectLanguage(filePath);
  let resultAst = {
    type: 'raw_file',
    text: content,
    startPosition: { row: 1, column: 1 },
    endPosition: { row: 1, column: 1 },
    children: [] as ParsedFile['ast']['children'],
  };
  let diagnostics: ParseDiagnostic[] = [];

  try {
    switch (language) {
      case 'yaml': {
        const res = parseYamlContent(content);
        resultAst = res.ast;
        diagnostics = res.diagnostics;
        break;
      }
      case 'json': {
        const res = parseJsonContent(content);
        resultAst = res.ast;
        diagnostics = res.diagnostics;
        break;
      }
      case 'dockerfile': {
        const res = parseDockerfileContent(content);
        resultAst = res.ast;
        diagnostics = res.diagnostics;
        break;
      }
      case 'python': {
        const res = parsePythonContent(content);
        resultAst = res.ast;
        diagnostics = res.diagnostics;
        break;
      }
      case 'typescript':
      case 'javascript': {
        const res = parseJsTsContent(content, language);
        resultAst = res.ast;
        diagnostics = res.diagnostics;
        break;
      }
      default: {
        // Unknown or plain text files
        resultAst = {
          type: 'text_file',
          text: content,
          startPosition: { row: 1, column: 1 },
          endPosition: { row: 1, column: 1 },
          children: [],
        };
        break;
      }
    }
  } catch (err) {
    diagnostics.push({
      message: `Parse execution failed: ${String(err)}`,
      severity: 'error',
    });
  }

  const relPath = (options?.relativePath ?? filePath).replace(/\\/g, '/').replace(/^\.\//, '');

  const parsedFile: ParsedFile = {
    path: relPath,
    relativePath: relPath,
    language,
    content,
    contentHash,
    ast: resultAst,
    diagnostics,
  };

  if (options?.cache) {
    options.cache.set(contentHash, parsedFile);
  }

  return parsedFile;
}
