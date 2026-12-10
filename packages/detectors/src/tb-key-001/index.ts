import { Finding, createFindingId, createKeyNodeId, createModuleNodeId } from '@timebomb/schema';
import { splitLines } from '@timebomb/parsers';
import { Detector, DetectorContext } from '../types.js';

export class KeyExpiryDetector implements Detector {
  public readonly id = 'TB-KEY-001';
  public readonly name = 'Token / Key Expiry Claim';
  public readonly defaultConfidence = 'heuristic' as const;

  public detect(context: DetectorContext): Finding[] {
    const findings: Finding[] = [];
    // Matches JWT-like structure: eyJ[a-zA-Z0-9_-]+\.eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+
    const jwtRegex = /\beyJ[a-zA-Z0-9_-]+\.(eyJ[a-zA-Z0-9_-]+)\.[a-zA-Z0-9_-]+\b/g;

    for (const file of context.files) {
      if (!file.content.includes('eyJ')) {
        continue;
      }

      const { lines } = splitLines(file.content);

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        jwtRegex.lastIndex = 0;
        let match: RegExpExecArray | null;

        while ((match = jwtRegex.exec(line)) !== null) {
          const payloadBase64 = match[1] ?? '';
          try {
            const jsonStr = Buffer.from(payloadBase64, 'base64url').toString('utf-8');
            const payload = JSON.parse(jsonStr) as { exp?: number; sub?: string };

            if (typeof payload.exp === 'number' && payload.exp > 0) {
              const lineNum = i + 1;
              const expDate = new Date(payload.exp * 1000);
              const expIso = expDate.toISOString();
              const diffMs = expDate.getTime() - context.clock.nowMs();
              const daysRemaining = Math.floor(diffMs / (1000 * 60 * 60 * 24));
              const isExpired = daysRemaining <= 0;

              const isKeyFile =
                file.path.endsWith('.key') ||
                file.path.endsWith('.pem') ||
                file.path.endsWith('.pub');
              const nodeId = isKeyFile
                ? createKeyNodeId(file.path, lineNum)
                : createModuleNodeId(file.path);
              const findingId = createFindingId(this.id, nodeId, file.path, lineNum, expIso);

              findings.push({
                id: findingId,
                detectorId: this.id,
                nodeId,
                detonatesAt: expIso,
                daysRemaining,
                severity: isExpired ? 'critical' : daysRemaining <= 30 ? 'high' : 'medium',
                confidence: this.defaultConfidence,
                evidence: [
                  {
                    file: file.path,
                    startLine: lineNum,
                    endLine: lineNum,
                    snippet: `JWT exp claim: ${payload.exp} (${expIso})`,
                    message: `Committed token carries an expiration claim ("exp": ${payload.exp}) that ${
                      isExpired ? 'expired' : 'expires'
                    } on ${expIso}`,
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
