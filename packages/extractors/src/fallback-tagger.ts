import { Edge } from '@rehan-shashi/timebomb-schema';
import { ParsedFile, splitLines } from '@rehan-shashi/timebomb-parsers';

/**
 * Checks whether a JS/TS try block around `targetLineIdx` actually handles errors
 * instead of merely logging and rethrowing them.
 */
function inspectEnclosingTryBlock(
  lines: string[],
  targetLineIdx: number,
): 'handled' | 'rethrown' | 'none' {
  const maxLineLength = 20000;
  const startCheck = Math.max(0, targetLineIdx - 20);
  let tryLineIdx = -1;
  let pyTryIndent = -1;

  // Walk backward tracking brace balance so we only match an actually enclosing try {
  let braceBalance = 0;
  for (let i = targetLineIdx; i >= startCheck; i--) {
    const rawLine = lines[i] ?? '';
    if (rawLine.length > maxLineLength) break;
    const trimmed = rawLine.trim();

    if (i < targetLineIdx) {
      for (let c = rawLine.length - 1; c >= 0; c--) {
        if (rawLine[c] === '}') braceBalance++;
        else if (rawLine[c] === '{') braceBalance--;
      }
    }

    if (
      (trimmed.startsWith('try {') || trimmed === 'try{' || trimmed === 'try') &&
      braceBalance <= 0
    ) {
      tryLineIdx = i;
      break;
    }

    if (trimmed === 'try:') {
      const tryIndent = rawLine.length - rawLine.trimStart().length;
      const targetLine = lines[targetLineIdx] ?? '';
      const targetIndent = targetLine.length - targetLine.trimStart().length;
      if (targetIndent > tryIndent) {
        tryLineIdx = i;
        pyTryIndent = tryIndent;
        break;
      }
    }
  }

  if (tryLineIdx === -1) {
    return 'none';
  }

  const scanLimit = Math.min(lines.length, targetLineIdx + 35);

  // Python try: / except: inspection
  if (pyTryIndent >= 0) {
    let inExcept = false;
    let hasReturn = false;
    let hasRethrow = false;
    for (let i = tryLineIdx + 1; i < scanLimit; i++) {
      const rawLine = lines[i] ?? '';
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const indent = rawLine.length - rawLine.trimStart().length;
      if (indent === pyTryIndent && trimmed.startsWith('except')) {
        inExcept = true;
        continue;
      }
      if (inExcept) {
        if (indent <= pyTryIndent) break;
        if (/^return\b/.test(trimmed)) hasReturn = true;
        if (/^raise\b/.test(trimmed)) hasRethrow = true;
      }
    }
    if (!inExcept) return 'handled';
    return hasRethrow && !hasReturn ? 'rethrown' : 'handled';
  }

  // JS/TS try { ... } catch (...) { ... } inspection
  let depth = 0;
  let seenTryOpen = false;
  let catchStartIdx = -1;
  for (let i = tryLineIdx; i < scanLimit; i++) {
    const rawLine = lines[i] ?? '';
    if (rawLine.length > maxLineLength) break;
    for (let c = 0; c < rawLine.length; c++) {
      if (rawLine[c] === '{') {
        depth++;
        seenTryOpen = true;
      } else if (rawLine[c] === '}') {
        depth--;
      }
    }
    if (seenTryOpen && i > tryLineIdx && /\bcatch\b/.test(rawLine)) {
      catchStartIdx = i;
      break;
    }
    if (seenTryOpen && depth <= 0 && !/\bcatch\b/.test(rawLine)) {
      // Look at next line for `catch`
      const nextLine = lines[i + 1] ?? '';
      if (/\bcatch\b/.test(nextLine)) {
        catchStartIdx = i + 1;
      }
      break;
    }
  }

  if (catchStartIdx === -1) {
    // try ... finally without catch: still unhandled if it throws
    return 'handled';
  }

  // Collect catch block body until its closing brace
  let catchDepth = 0;
  let enteredCatch = false;
  const catchLines: string[] = [];
  for (let i = catchStartIdx; i < Math.min(lines.length, catchStartIdx + 25); i++) {
    const rawLine = lines[i] ?? '';
    if (rawLine.length > maxLineLength) break;
    catchLines.push(rawLine);
    const startCol = i === catchStartIdx ? Math.max(0, rawLine.indexOf('catch')) : 0;
    for (let c = startCol; c < rawLine.length; c++) {
      if (rawLine[c] === '{') {
        catchDepth++;
        enteredCatch = true;
      } else if (rawLine[c] === '}') {
        catchDepth--;
      }
    }
    if (enteredCatch && catchDepth <= 0) break;
  }

  const catchBody = catchLines.join('\n');
  const hasRethrow = /\bthrow\b/.test(catchBody);
  const hasReturn = /\breturn\b/.test(catchBody);
  if (hasRethrow && !hasReturn) {
    return 'rethrown';
  }
  return 'handled';
}

function hasFlagGuard(lines: string[], targetLineIdx: number): boolean {
  const start = Math.max(0, targetLineIdx - 5);
  for (let i = targetLineIdx; i >= start; i--) {
    const line = lines[i] ?? '';
    if (line.length > 20000) continue;
    if (
      (line.includes('if') || line.includes('?')) &&
      (/\b(?:featureFlags?|isFeatureEnabled|useFeatureFlag|flags)\b/.test(line) ||
        /\b(?:config|settings|env)\.enable[A-Z_]/i.test(line) ||
        /\bFEATURE_[A-Z0-9_]+\b/.test(line))
    ) {
      return true;
    }
  }
  return false;
}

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
    if (edge.fallback !== 'none' || edge.confidence === 'declared') {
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

    const lineContent = lines[targetLineIdx] ?? '';
    if (lineContent.length > 20000) {
      return edge;
    }

    // Check enclosing try/catch (must actually handle rather than rethrow)
    const tryState = inspectEnclosingTryBlock(lines, targetLineIdx);
    if (tryState === 'handled') {
      return {
        ...edge,
        kind: 'optional',
        fallback: 'try-catch',
      };
    }

    // Promise.allSettled / .catch(...) guards
    const nextLine = lines[targetLineIdx + 1] ?? '';
    if (
      lineContent.includes('Promise.allSettled(') ||
      lineContent.includes('.catch(') ||
      nextLine.trim().startsWith('.catch(')
    ) {
      return {
        ...edge,
        kind: 'optional',
        fallback: 'try-catch',
      };
    }

    // Feature-flag guards
    if (hasFlagGuard(lines, targetLineIdx)) {
      return {
        ...edge,
        kind: 'optional',
        fallback: 'flag-guard',
      };
    }

    // Circuit-breaker wrappers (opossum, cockatiel, circuitBreaker, etc.)
    if (
      lineContent.includes('Breaker') ||
      lineContent.includes('breaker') ||
      lineContent.includes('fallback') ||
      lineContent.includes('opossum') ||
      lineContent.includes('cockatiel')
    ) {
      if (
        /\b(?:opossum|cockatiel|breaker|circuitBreaker|withFallback|fallback)\b/i.test(lineContent)
      ) {
        return {
          ...edge,
          kind: 'optional',
          fallback: 'circuit-breaker',
        };
      }
    }

    // Retry helpers (pRetry, withRetry, retryAsync, etc.)
    if (
      lineContent.includes('retry') ||
      lineContent.includes('Retry') ||
      lineContent.includes('attempt')
    ) {
      if (/\b(?:pRetry|retry|withRetry|retryAsync|attempt)\b/.test(lineContent)) {
        return {
          ...edge,
          kind: 'optional',
          fallback: 'retry',
        };
      }
    }

    return edge;
  });
}
