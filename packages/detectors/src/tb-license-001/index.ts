import { Finding, createFindingId, createModuleNodeId } from '@timebomb/schema';
import { splitLines } from '@timebomb/parsers';
import { Detector, DetectorContext } from '../types.js';

export class LicenseExpiryDetector implements Detector {
  public readonly id = 'TB-LICENSE-001';
  public readonly name = 'License / Trial Expiration in Configs';
  public readonly defaultConfidence = 'heuristic' as const;

  public detect(context: DetectorContext): Finding[] {
    const findings: Finding[] = [];
    const maxLineLength = context.config?.limits?.maxLineLength ?? 20000;
    // Key/field names like license_expires, trial_end, valid_until, license_expiry
    const licenseKeyRegex =
      /(?:license_expiry|license_expires|trial_end|valid_until|licenseExpiry|trialEnd)\s*[:=]\s*['"]?(\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)?)['"]?/i;

    for (const file of context.files) {
      const { lines } = splitLines(file.content);

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        if (line.length > maxLineLength) {
          continue;
        }
        const match = line.match(licenseKeyRegex);

        if (match) {
          const rawDate = match[1] ?? '';
          const targetIso = rawDate.includes('T') ? rawDate : `${rawDate}T00:00:00.000Z`;
          const parsed = new Date(targetIso);

          if (isNaN(parsed.getTime())) {
            continue;
          }

          const lineNum = i + 1;
          const diffMs = parsed.getTime() - context.clock.nowMs();
          const daysRemaining = Math.floor(diffMs / (1000 * 60 * 60 * 24));
          const isExpired = daysRemaining <= 0;

          const nodeId = createModuleNodeId(file.path);
          const findingId = createFindingId(this.id, nodeId, file.path, lineNum, targetIso);

          findings.push({
            id: findingId,
            detectorId: this.id,
            nodeId,
            detonatesAt: targetIso,
            daysRemaining,
            severity: isExpired ? 'critical' : daysRemaining <= 30 ? 'high' : 'medium',
            confidence: this.defaultConfidence,
            evidence: [
              {
                file: file.path,
                startLine: lineNum,
                endLine: lineNum,
                snippet: line.trim(),
                message: `License / trial validity marker set to "${rawDate}" ${
                  isExpired ? 'has expired' : `expires in ${daysRemaining} days`
                }`,
              },
            ],
            remediation: {
              suggestion: 'Renew commercial software license or update test fixture validity date.',
              docsUrl: 'https://docs.timebomb.dev/detectors/TB-LICENSE-001',
            },
          });
        }
      }
    }

    return findings;
  }
}
