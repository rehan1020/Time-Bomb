export interface LongLineCheckResult {
  hasLongLines: boolean;
  firstLine: number;
  skippedCount: number;
}

/**
 * Strips a leading UTF-8 BOM (`\uFEFF`) if present and reports whether a BOM was stripped
 * so column accounting can track raw vs normalized line-1 offsets deterministically.
 */
export function stripBom(content: string): { text: string; hadBom: boolean } {
  if (content.startsWith('\uFEFF')) {
    return { text: content.slice(1), hadBom: true };
  }
  return { text: content, hadBom: false };
}

/**
 * Splits text into lines identically across OSes for LF (`\n`), CRLF (`\r\n`), and lone CR (`\r`),
 * stripping a leading UTF-8 BOM if present.
 */
export function splitLines(content: string): { lines: string[]; hadBom: boolean } {
  const { text, hadBom } = stripBom(content);
  return {
    lines: text.split(/\r\n|\r|\n/),
    hadBom,
  };
}

/**
 * Checks content for lines exceeding maxLineLength.
 * Returns 1-based first offending line and count of long lines.
 */
export function checkLongLines(content: string, maxLineLength = 20000): LongLineCheckResult {
  const { lines } = splitLines(content);
  let firstLine = -1;
  let skippedCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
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
  const { lines: rawLines } = splitLines(content);
  const lines: string[] = [];
  let skippedCount = 0;
  let firstSkippedLine: number | undefined;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i] ?? '';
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
