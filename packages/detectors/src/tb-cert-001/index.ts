import { X509Certificate } from 'node:crypto';
import { Finding, createFindingId, createCertNodeId } from '@timebomb/schema';
import { splitLines } from '@timebomb/parsers';
import { Detector, DetectorContext } from '../types.js';

export class CertExpiryDetector implements Detector {
  public readonly id = 'TB-CERT-001';
  public readonly name = 'Committed X.509 Certificate Expiry';
  public readonly defaultConfidence = 'exact' as const;

  public detect(context: DetectorContext): Finding[] {
    const findings: Finding[] = [];
    const pemRegex = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g;

    for (const file of context.files) {
      // Fast check before running regex
      if (!file.content.includes('-----BEGIN CERTIFICATE-----')) {
        continue;
      }

      let match: RegExpExecArray | null;
      let certIndex = 0;
      while ((match = pemRegex.exec(file.content)) !== null) {
        const pem = match[0];
        const matchIndex = match.index;

        // Calculate line range
        const before = file.content.slice(0, matchIndex);
        const startLine = splitLines(before).lines.length;
        const lineCount = splitLines(pem).lines.length;
        const endLine = startLine + lineCount - 1;

        try {
          const cert = new X509Certificate(pem);
          const notAfterDate = new Date(cert.validTo);
          const notAfterIso = notAfterDate.toISOString();
          const diffMs = notAfterDate.getTime() - context.clock.nowMs();
          const daysRemaining = Math.floor(diffMs / (1000 * 60 * 60 * 24));

          const severity =
            daysRemaining <= 0
              ? 'critical'
              : daysRemaining <= 30
                ? 'high'
                : daysRemaining <= 90
                  ? 'medium'
                  : 'low';

          const nodeId = createCertNodeId(file.path, certIndex);
          certIndex++;
          const findingId = createFindingId(this.id, nodeId, file.path, startLine, notAfterIso);

          findings.push({
            id: findingId,
            detectorId: this.id,
            nodeId,
            detonatesAt: notAfterIso,
            daysRemaining,
            severity,
            confidence: this.defaultConfidence,
            evidence: [
              {
                file: file.path,
                startLine,
                endLine,
                snippet: `Subject: ${cert.subject}\nIssuer: ${cert.issuer}\nSHA256: ${cert.fingerprint256}\nValid To: ${cert.validTo}`,
                message: `X.509 certificate expires on ${notAfterIso} (${daysRemaining} days remaining)`,
              },
            ],
            remediation: {
              suggestion: `Rotate certificate for subject "${cert.subject}" before ${notAfterIso}.`,
              docsUrl: 'https://docs.timebomb.dev/detectors/TB-CERT-001',
            },
          });
        } catch {
          // Skip invalid/unparseable PEM structures softly
        }
      }
    }

    return findings;
  }
}
