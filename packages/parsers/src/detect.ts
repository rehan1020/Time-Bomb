import path from 'node:path';
import { Language } from './types.js';

/**
 * Detects the programming / configuration language of a file based on name and extension.
 */
export function detectLanguage(filePath: string): Language {
  const baseName = path.basename(filePath);
  const ext = path.extname(filePath).toLowerCase();

  if (
    baseName === 'Dockerfile' ||
    baseName.startsWith('Dockerfile.') ||
    baseName.endsWith('.dockerfile')
  ) {
    return 'dockerfile';
  }

  switch (ext) {
    case '.ts':
    case '.tsx':
    case '.mts':
    case '.cts':
      return 'typescript';
    case '.js':
    case '.jsx':
    case '.mjs':
    case '.cjs':
      return 'javascript';
    case '.py':
    case '.pyw':
      return 'python';
    case '.yaml':
    case '.yml':
      return 'yaml';
    case '.json':
    case '.json5':
      return 'json';
    default:
      return 'unknown';
  }
}
