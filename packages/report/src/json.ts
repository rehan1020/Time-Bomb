import { Report, stableStringify } from '@timebomb/schema';

export function renderJsonReport(report: Report): string {
  return stableStringify(report, 2);
}
