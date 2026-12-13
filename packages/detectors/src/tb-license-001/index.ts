import {
  Finding,
  FindingStatus,
  computeDaysRemaining,
  createFindingId,
  createModuleNodeId,
} from '@rehan-shashi/timebomb-schema';
import { parseCalendarDate } from '@rehan-shashi/timebomb-core';
import { splitLines } from '@rehan-shashi/timebomb-parsers';
import { Detector, DetectorContext } from '../types.js';

export class LicenseExpiryDetector implements Detector {
  public readonly id = 'TB-LICENSE-001';
  public readonly name = 'License / Trial Expiration in Configs';
  public readonly defaultConfidence = 'heuristic' as const;

  public detect(context: DetectorContext): Finding[] {
    const findings: Finding[] = [];
    const maxLineLength = context.config?.limits?.maxLineLength ?? 20000;
    const nowMs = context.clock.nowMs();

    // Require explicit license / trial / subscription / evaluation context (reject generic session/cookie expires)
    const licenseKeyRegex =
      /(?:license_expiry|license_expires|licenseExpiry|trial_end|trialEnd|subscription_end|subscription_expires|evaluation_end|(?:commercial\s+)?license(?:\s+\w+){0,2}\s+(?:expires?|valid_until)|(?:trial|subscription|evaluation)\s+(?:expires?|valid_until))\s*[:=]?\s*['"]?(\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)?)['"]?/i;

    for (const file of context.files) {
      const { lines } = splitLines(file.content);

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        if (line.length > maxLineLength) {
          continue;
        }
        if (/\b(?:session|cookie|cache|csrf|oauth)_?(?:expires?|expiry|ttl)\b/i.test(line)) {
          continue;
        }

        const match = line.match(licenseKeyRegex);
        if (match) {
          const rawDate = match[1] ?? '';
          const parsed = parseCalendarDate(rawDate, { role: 'end' });
          if (!parsed.ok) {
            continue;
          }

          const lineNum = i + 1;
          const daysRemaining = computeDaysRemaining(parsed.utcMs, nowMs);
          const isExpired = parsed.utcMs <= nowMs;
          const status: FindingStatus = isExpired ? 'expired' : 'upcoming';

          const nodeId = createModuleNodeId(file.path);
          const findingId = createFindingId(this.id, nodeId, file.path, lineNum, parsed.iso);

          findings.push({
            id: findingId,
            detectorId: this.id,
            nodeId,
            detonatesAt: parsed.iso,
            daysRemaining,
            severity: isExpired ? 'critical' : daysRemaining <= 30 ? 'high' : 'medium',
            confidence: this.defaultConfidence,
            status,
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
