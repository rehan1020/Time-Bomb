import { Report, stableStringify } from '@timebomb/schema';
import { redactReport } from '@timebomb/redact';

export function renderJsonReport(report: Report): string {
  return stableStringify(redactReport(report), 2);
}
