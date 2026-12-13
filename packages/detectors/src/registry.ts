import { Finding, compareCodepoints } from '@rehan-shashi/timebomb-schema';
import { Detector, DetectorContext } from './types.js';
import { CertExpiryDetector } from './tb-cert-001/index.js';
import { EolDetector } from './tb-eol-001/index.js';
import { CronDetector } from './tb-cron-001/index.js';
import { TodoDetector } from './tb-todo-001/index.js';
import { GhaDeprecationDetector } from './tb-gha-001/index.js';
import { DateCutoffDetector } from './tb-date-001/index.js';
import { Y2038Detector } from './tb-y2038-001/index.js';
import { DstSensitivityDetector } from './tb-dst-001/index.js';
import { LeapYearDetector } from './tb-leap-001/index.js';
import { KeyExpiryDetector } from './tb-key-001/index.js';
import { LicenseExpiryDetector } from './tb-license-001/index.js';

export const ALL_DETECTORS: Detector[] = [
  new CertExpiryDetector(),
  new EolDetector(),
  new CronDetector(),
  new TodoDetector(),
  new GhaDeprecationDetector(),
  new DateCutoffDetector(),
  new Y2038Detector(),
  new DstSensitivityDetector(),
  new LeapYearDetector(),
  new KeyExpiryDetector(),
  new LicenseExpiryDetector(),
];

/**
 * Runs all enabled detectors against the parsed files and context.
 * Pure function: no I/O, no network.
 * Returns deterministically sorted findings.
 */
export function runAllDetectors(
  context: DetectorContext,
  detectors: Detector[] = ALL_DETECTORS,
): Finding[] {
  const allFindings: Finding[] = [];
  const disabledSet = new Set(context.config?.detectors?.disabled ?? []);
  const minConfidence = context.config?.detectors?.minConfidence ?? 'heuristic';
  const includeExperimental = Boolean(context.config?.detectors?.includeExperimental);

  for (const detector of detectors) {
    if (disabledSet.has(detector.id)) {
      continue;
    }

    if (detector.experimental && !includeExperimental) {
      continue;
    }

    try {
      const detectorFindings = detector.detect(context);
      for (const finding of detectorFindings) {
        // Filter by minConfidence: if 'exact', skip 'heuristic'
        if (minConfidence === 'exact' && finding.confidence === 'heuristic') {
          continue;
        }
        allFindings.push(finding);
      }
    } catch (err) {
      console.warn(`[Detector ${detector.id}] Failed during analysis:`, err);
    }
  }

  // Sort findings deterministically by ID
  allFindings.sort((a, b) => compareCodepoints(a.id, b.id));

  return allFindings;
}
