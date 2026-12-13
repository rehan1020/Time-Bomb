import {
  Finding,
  FindingStatus,
  computeDaysRemaining,
  createFindingId,
  createKeyNodeId,
  createModuleNodeId,
} from '@rehan-shashi/timebomb-schema';
import { parseEpochTimestamp } from '@rehan-shashi/timebomb-core';
import { splitLines } from '@rehan-shashi/timebomb-parsers';
import { Detector, DetectorContext } from '../types.js';

export class KeyExpiryDetector implements Detector {
  public readonly id = 'TB-KEY-001';
  public readonly name = 'Token / Key Expiry Claim';
  public readonly defaultConfidence = 'heuristic' as const;

  public detect(context: DetectorContext): Finding[] {
    const findings: Finding[] = [];
    const nowMs = context.clock.nowMs();
    const maxLineLength = context.config?.limits?.maxLineLength ?? 20000;
    // Matches JWT-like structure: eyJ[a-zA-Z0-9_-]+\.eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+
    const jwtRegex = /\beyJ[a-zA-Z0-9_-]+\.(eyJ[a-zA-Z0-9_-]+)\.[a-zA-Z0-9_-]+\b/g;

    for (const file of context.files) {
      if (!file.content.includes('eyJ')) {
        continue;
      }

      const { lines } = splitLines(file.content);

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        if (line.length > maxLineLength) {
          continue;
        }
        jwtRegex.lastIndex = 0;
        let match: RegExpExecArray | null;

        while ((match = jwtRegex.exec(line)) !== null) {
          const payloadBase64 = match[1] ?? '';
          try {
            const jsonStr = Buffer.from(payloadBase64, 'base64url').toString('utf-8');
            const payload = JSON.parse(jsonStr) as {
              exp?: number;
              nbf?: number;
              iat?: number;
              sub?: string;
            };

            if (typeof payload.exp === 'number' && payload.exp > 0) {
              const expParsed = parseEpochTimestamp(payload.exp);
              if (!expParsed.ok) continue;

              const nbfParsed =
                typeof payload.nbf === 'number' && payload.nbf > 0
                  ? parseEpochTimestamp(payload.nbf)
                  : null;
              const iatParsed =
                typeof payload.iat === 'number' && payload.iat > 0
                  ? parseEpochTimestamp(payload.iat)
                  : null;

              const unitMismatch =
                (nbfParsed?.ok && nbfParsed.unit !== expParsed.unit) ||
                (iatParsed?.ok && iatParsed.unit !== expParsed.unit);

              const lineNum = i + 1;
              const expIso = expParsed.iso;
              const daysRemaining = computeDaysRemaining(expParsed.utcMs, nowMs);

              let status: FindingStatus = 'upcoming';
              if (nbfParsed?.ok && nbfParsed.utcMs > nowMs) {
                status = 'not-yet-valid';
              } else if (expParsed.utcMs <= nowMs) {
                status = 'expired';
              }

              const isKeyFile =
                file.path.endsWith('.key') ||
                file.path.endsWith('.pem') ||
                file.path.endsWith('.pub');
              const nodeId = isKeyFile
                ? createKeyNodeId(file.path, lineNum)
                : createModuleNodeId(file.path);
              const findingId = createFindingId(this.id, nodeId, file.path, lineNum, expIso);

              const mismatchNote = unitMismatch ? ' [unit mismatch between exp and nbf/iat]' : '';

              findings.push({
                id: findingId,
                detectorId: this.id,
                nodeId,
                detonatesAt: expIso,
                daysRemaining,
                severity:
                  status === 'expired' ? 'critical' : daysRemaining <= 30 ? 'high' : 'medium',
                confidence: this.defaultConfidence,
                status,
                evidence: [
                  {
                    file: file.path,
                    startLine: lineNum,
                    endLine: lineNum,
                    snippet: `JWT claims: exp=${payload.exp} [${expParsed.unit}] (${expIso})${nbfParsed?.ok ? ` nbf=${nbfParsed.iso}` : ''}`,
                    message: `Committed JWT token carries an "exp" claim (${expIso}, ${expParsed.unit}) which ${
                      status === 'expired'
                        ? 'has expired'
                        : status === 'not-yet-valid'
                          ? 'is not yet valid'
                          : 'expires cleanly in ' + daysRemaining + 'd'
                    }${mismatchNote}`,
                  },
                ],
                remediation: {
                  suggestion:
                    'Rotate expired token and store credentials in secure secret management instead of committed files.',
                  docsUrl: 'https://docs.timebomb.dev/detectors/TB-KEY-001',
                },
              });
            }
          } catch {
            // Ignore unparseable tokens
          }
        }
      }
    }

    return findings;
  }
}
