export interface LongLineCheckResult {
  hasLongLines: boolean;
  firstLine: number;
  skippedCount: number;
}

/**
 * Checks content for lines exceeding maxLineLength.
 * Returns 1-based first offending line and count of long lines.
 */
export function checkLongLines(content: string, maxLineLength = 20000): LongLineCheckResult {
  const lines = content.split('\n');
  let firstLine = -1;
  let skippedCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i] ?? '';
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line.length > maxLineLength) {
      if (firstLine === -1) {
        firstLine = i + 1;
      }
      skippedCount++;
    }
  }

  return {
    hasLongLines: skippedCount > 0,
    firstLine: firstLine === -1 ? 1 : firstLine,
    skippedCount,
  };
}

/**
 * Splits content into lines, replacing any line that exceeds maxLineLength
 * with an empty string so line numbers are preserved while skipping long lines.
 */
export function splitScannableLines(
  content: string,
  maxLineLength = 20000,
): { lines: string[]; skippedCount: number; firstSkippedLine?: number } {
  const rawLines = content.split('\n');
  const lines: string[] = [];
  let skippedCount = 0;
  let firstSkippedLine: number | undefined;

  for (let i = 0; i < rawLines.length; i++) {
    const rawLine = rawLines[i] ?? '';
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line.length > maxLineLength) {
      lines.push('');
      skippedCount++;
      if (firstSkippedLine === undefined) {
        firstSkippedLine = i + 1;
      }
    } else {
      lines.push(line);
    }
  }

  return {
    lines,
    skippedCount,
    firstSkippedLine,
  };
}
