import { X509Certificate } from 'node:crypto';
import {
  Finding,
  FindingStatus,
  computeDaysRemaining,
  createFindingId,
  createCertNodeId,
} from '@rehan-shashi/timebomb-schema';
import { splitLines } from '@rehan-shashi/timebomb-parsers';
import { Detector, DetectorContext } from '../types.js';
import { parseDerCertificateInfo } from './asn1.js';

export { parseDerCertificateTime, parseDerCertificateInfo } from './asn1.js';

function pemToDerBuffer(pemBody: string): Buffer | null {
  const b64 = pemBody
    .replace(/-----BEGIN CERTIFICATE-----/g, '')
    .replace(/-----END CERTIFICATE-----/g, '')
    .replace(/\\r|\\n|\s+/g, '');
  if (!b64 || !/^[A-Za-z0-9+/=]+$/.test(b64)) {
    return null;
  }
  try {
    return Buffer.from(b64, 'base64');
  } catch {
    return null;
  }
}

export class CertExpiryDetector implements Detector {
  public readonly id = 'TB-CERT-001';
  public readonly name = 'Committed X.509 Certificate Expiry';
  public readonly defaultConfidence = 'exact' as const;

  public detect(context: DetectorContext): Finding[] {
    const findings: Finding[] = [];
    const nowMs = context.clock.nowMs();

    for (const file of context.files) {
      let certIndex = 0;

      const emitFromDer = (
        der: Buffer,
        startLine: number,
        endLine: number,
        rawPemForDisplay?: string,
      ) => {
        const asn1 = parseDerCertificateInfo(der);
        if (!asn1.ok) {
          context.diagnostics?.push({
            code: 'MALFORMED_CERTIFICATE',
            message: `Unparseable X.509 certificate in ${file.path} at line ${startLine}: ${asn1.reason}`,
            file: file.path,
            line: startLine,
            severity: 'warning',
          });
          return;
        }

        // Cross-check with node:crypto X509Certificate for richer subject formatting when supported
        let subjectDisplay = asn1.subject;
        let issuerDisplay = asn1.issuer;
        let fingerprintDisplay = asn1.fingerprint256;
        try {
          const x509Input = rawPemForDisplay ?? der;
          const x509 = new X509Certificate(x509Input);
          if (x509.subject) subjectDisplay = x509.subject;
          if (x509.issuer) issuerDisplay = x509.issuer;
          if (x509.fingerprint256) fingerprintDisplay = x509.fingerprint256;
        } catch {
          // Pure in-repo ASN.1 parse already validated validity & dates
        }

        const daysRemaining = computeDaysRemaining(asn1.notAfterMs, nowMs);
        let status: FindingStatus = 'upcoming';
        if (asn1.notBeforeMs > nowMs) {
          status = 'not-yet-valid';
        } else if (asn1.notAfterMs <= nowMs) {
          status = 'expired';
        }

        const severity =
          status === 'not-yet-valid'
            ? 'medium'
            : daysRemaining <= 0
              ? 'critical'
              : daysRemaining <= 30
                ? 'high'
                : daysRemaining <= 90
                  ? 'medium'
                  : 'low';

        const nodeId = createCertNodeId(file.path, certIndex);
        certIndex++;
        const findingId = createFindingId(this.id, nodeId, file.path, startLine, asn1.notAfterIso);

        const roleLabel = asn1.isCa ? 'CA' : 'Leaf';
        findings.push({
          id: findingId,
          detectorId: this.id,
          nodeId,
          detonatesAt: asn1.notAfterIso,
          daysRemaining,
          severity,
          confidence: this.defaultConfidence,
          status,
          evidence: [
            {
              file: file.path,
              startLine,
              endLine,
              snippet: `Subject: ${subjectDisplay}\nIssuer: ${issuerDisplay}\nSHA256: ${fingerprintDisplay}\nValid To: ${asn1.notAfterIso}`,
              message: `X.509 ${roleLabel} certificate (serial ${asn1.serialHex}) ${
                status === 'not-yet-valid'
                  ? `is not valid until ${asn1.notBeforeIso} and expires on ${asn1.notAfterIso}`
                  : `expires on ${asn1.notAfterIso} (${daysRemaining} days remaining)`
              }`,
            },
          ],
          remediation: {
            suggestion: `Rotate certificate for subject "${subjectDisplay}" before ${asn1.notAfterIso}.`,
            docsUrl: 'https://docs.timebomb.dev/detectors/TB-CERT-001',
          },
        });
      };

      // 1. Raw DER binary cert encoded deterministically by walker
      if (file.content.startsWith('__TIMEBOMB_DER_BASE64__:')) {
        const b64 = file.content.slice('__TIMEBOMB_DER_BASE64__:'.length);
        const der = Buffer.from(b64, 'base64');
        emitFromDer(der, 1, 1);
        continue;
      }

      // 2. Standard PEM blocks (including bundles with whitespace/garbage/CRLF & truncated PEM detection)
      if (file.content.includes('-----BEGIN CERTIFICATE-----')) {
        const beginMarker = '-----BEGIN CERTIFICATE-----';
        const endMarker = '-----END CERTIFICATE-----';

        // Handle inline escaped PEMs in YAML/JSON/.env (e.g. "-----BEGIN CERTIFICATE-----\n...")
        if (!file.content.includes('\n-----END') && file.content.includes('\\n')) {
          const { lines } = splitLines(file.content);
          for (let i = 0; i < lines.length; i++) {
            const line = lines[i] ?? '';
            const beginIdx = line.indexOf(beginMarker);
            if (beginIdx === -1) continue;
            const endIdx = line.indexOf(endMarker, beginIdx + beginMarker.length);
            if (endIdx !== -1) {
              const rawInline = line.slice(beginIdx, endIdx + endMarker.length);
              const unescaped = rawInline.replace(/\\r\\n|\\n|\\r/g, '\n');
              const der = pemToDerBuffer(unescaped);
              if (der) {
                emitFromDer(der, i + 1, i + 1, unescaped);
              } else {
                context.diagnostics?.push({
                  code: 'MALFORMED_CERTIFICATE',
                  message: `Malformed inline PEM certificate in ${file.path} line ${i + 1}`,
                  file: file.path,
                  line: i + 1,
                  severity: 'warning',
                });
              }
            } else {
              context.diagnostics?.push({
                code: 'MALFORMED_CERTIFICATE',
                message: `Truncated inline PEM certificate block in ${file.path} line ${i + 1}`,
                file: file.path,
                line: i + 1,
                severity: 'warning',
              });
            }
          }
          continue;
        }

        let searchFrom = 0;
        while (searchFrom < file.content.length) {
          const startIdx = file.content.indexOf(beginMarker, searchFrom);
          if (startIdx === -1) break;

          const startLine = splitLines(file.content.slice(0, startIdx)).lines.length;
          const endIdx = file.content.indexOf(endMarker, startIdx + beginMarker.length);
          const nextBeginIdx = file.content.indexOf(beginMarker, startIdx + beginMarker.length);

          if (endIdx === -1 || (nextBeginIdx !== -1 && nextBeginIdx < endIdx)) {
            context.diagnostics?.push({
              code: 'MALFORMED_CERTIFICATE',
              message: `Truncated or unterminated PEM certificate block in ${file.path} at line ${startLine}`,
              file: file.path,
              line: startLine,
              severity: 'warning',
            });
            searchFrom = nextBeginIdx !== -1 ? nextBeginIdx : file.content.length;
            continue;
          }

          const blockEnd = endIdx + endMarker.length;
          const pemBlock = file.content.slice(startIdx, blockEnd);
          const lineCount = splitLines(pemBlock).lines.length;
          const endLine = startLine + lineCount - 1;
          const der = pemToDerBuffer(pemBlock);
          if (!der) {
            context.diagnostics?.push({
              code: 'MALFORMED_CERTIFICATE',
              message: `Corrupt Base64 inside PEM certificate block in ${file.path} at line ${startLine}`,
              file: file.path,
              line: startLine,
              severity: 'warning',
            });
          } else {
            emitFromDer(der, startLine, endLine, pemBlock);
          }
          searchFrom = blockEnd;
        }
        continue;
      }

      // 3. Kubernetes Secret base64-encoded tls.crt field (YAML/JSON)
      if (file.language === 'yaml' || file.language === 'json') {
        const { lines } = splitLines(file.content);
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i] ?? '';
          const tlsMatch = line.match(
            /^\s*["']?(?:tls\.crt|ca\.crt|client\.crt)["']?\s*:\s*["']?([A-Za-z0-9+/=]{64,65536})["']?\s*,?\s*$/,
          );
          if (!tlsMatch) continue;
          try {
            const decodedBuf = Buffer.from(tlsMatch[1]!, 'base64');
            if (decodedBuf.length > 65536) continue;
            const decodedStr = decodedBuf.toString('utf-8');
            if (decodedStr.includes('-----BEGIN CERTIFICATE-----')) {
              const der = pemToDerBuffer(decodedStr);
              if (der) {
                emitFromDer(der, i + 1, i + 1, decodedStr);
              }
            } else if (decodedBuf.length >= 4 && decodedBuf[0] === 0x30) {
              emitFromDer(decodedBuf, i + 1, i + 1);
            }
          } catch {
            // ignore non-cert base64 fields softly
          }
        }
      }
    }

    return findings;
  }
}
