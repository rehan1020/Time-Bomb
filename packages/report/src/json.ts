import { Report, stableStringify } from '@rehan-shashi/timebomb-schema';
import { redactReport } from '@rehan-shashi/timebomb-redact';

export function renderJsonReport(report: Report): string {
  return stableStringify(redactReport(report), 2);
}
