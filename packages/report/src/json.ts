import { Report } from '@timebomb/schema';

export function renderJsonReport(report: Report): string {
  return JSON.stringify(report, null, 2);
}
