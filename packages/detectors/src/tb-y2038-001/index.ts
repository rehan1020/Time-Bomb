import { Finding, createFindingId, createModuleNodeId } from '@timebomb/schema';
import { splitLines } from '@timebomb/parsers';
import { Detector, DetectorContext } from '../types.js';

export class Y2038Detector implements Detector {
  public readonly id = 'TB-Y2038-001';
  public readonly name = 'Year 2038 32-bit Epoch Overflow';
  public readonly defaultConfidence = 'heuristic' as const;
  public readonly detonatesAt = '2038-01-19T03:14:07.000Z';

  public detect(context: DetectorContext): Finding[] {
    const findings: Finding[] = [];
    // Matches SQL INT timestamp columns, Prisma Int timestamps, or C int32 epoch
    const y2038Regex =
      /(?:(\b[a-zA-Z0-9]+_(?:at|time)\b|\b(?:timestamp|epoch|expires_at)\b)\s+(?:INT|INTEGER|INT4)\b|@db\.Int\b[^\r\n]*?\b(?:timestamp|expires_at)\b)/i;

    const maxLineLength = context.config?.limits?.maxLineLength ?? 20000;
    const y2038Date = new Date(this.detonatesAt);
    const diffMs = y2038Date.getTime() - context.clock.nowMs();
    const daysRemaining = Math.floor(diffMs / (1000 * 60 * 60 * 24));

    for (const file of context.files) {
      const { lines } = splitLines(file.content);

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        if (line.length > maxLineLength || !/int/i.test(line)) {
          continue;
        }
        const match = line.match(y2038Regex);

        if (match) {
          const lineNum = i + 1;
          const matchedToken = match[0];
          const nodeId = createModuleNodeId(file.path);
          const findingId = createFindingId(this.id, nodeId, file.path, lineNum, this.detonatesAt);

          findings.push({
            id: findingId,
            detectorId: this.id,
            nodeId,
            detonatesAt: this.detonatesAt,
            daysRemaining,
            severity: 'medium',
            confidence: this.defaultConfidence,
            evidence: [
              {
                file: file.path,
                startLine: lineNum,
                endLine: lineNum,
                snippet: line.trim(),
                message: `32-bit signed integer used for timestamp storage (${matchedToken}), subject to Year 2038 integer overflow.`,
              },
            ],
            remediation: {
              suggestion:
                'Migrate 32-bit integer timestamp column or variable to 64-bit integer (BIGINT / int64) or TIMESTAMP WITH TIME ZONE.',
              docsUrl: 'https://docs.timebomb.dev/detectors/TB-Y2038-001',
            },
          });
        }
      }
    }

    return findings;
  }
}
