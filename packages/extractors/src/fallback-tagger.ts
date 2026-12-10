import { Edge } from '@timebomb/schema';
import { ParsedFile, splitLines } from '@timebomb/parsers';

/**
 * Inspects edges and detects whether their callsite is guarded by try/catch, circuit breaker,
 * flag guard, or retry logic. If guarded, downgrades kind to "optional" and tags the fallback.
 */
export function tagEdgeFallbacks(edges: Edge[], files: ParsedFile[]): Edge[] {
  const fileContentMap = new Map<string, string>();
  for (const f of files) {
    fileContentMap.set(f.path, f.content);
  }

  return edges.map((edge) => {
    // If already has fallback or is declared, retain it
    if (edge.fallback !== 'none') {
      return edge;
    }

    const content = fileContentMap.get(edge.evidence.file);
    if (!content) {
      return edge;
    }

    const { lines } = splitLines(content);
    const targetLineIdx = edge.evidence.line - 1;
    if (targetLineIdx < 0 || targetLineIdx >= lines.length) {
      return edge;
    }

    // Look back up to 15 lines for an enclosing try block
    let isInsideTry = false;
    const startCheck = Math.max(0, targetLineIdx - 15);
    for (let i = targetLineIdx; i >= startCheck; i--) {
      const line = lines[i]?.trim() ?? '';
      if (line.startsWith('try {') || line.startsWith('try:') || line === 'try') {
        isInsideTry = true;
        break;
      }
    }

    // Check surrounding line for retry / fallback wrappers
    const lineContent = lines[targetLineIdx] ?? '';
    const hasRetry = /\b(?:retry|withRetry|retryAsync|attempt)\b/i.test(lineContent);
    const hasBreaker = /\b(?:breaker|circuitBreaker|fallback)\b/i.test(lineContent);

    if (isInsideTry) {
      return {
        ...edge,
        kind: 'optional',
        fallback: 'try-catch',
      };
    }

    if (hasRetry) {
      return {
        ...edge,
        kind: 'optional',
        fallback: 'retry',
      };
    }

    if (hasBreaker) {
      return {
        ...edge,
        kind: 'optional',
        fallback: 'circuit-breaker',
      };
    }

    return edge;
  });
}
