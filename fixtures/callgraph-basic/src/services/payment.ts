import { auditTrail, getAppVersion } from '#internal/helpers';

export function processPayment(amount: number): string {
  try {
    auditTrail(`charge:${amount}`);
    return getAppVersion();
  } catch {
    return 'degraded';
  }
}

export function processCriticalPayment(amount: number): string {
  try {
    auditTrail(`critical:${amount}`);
    return getAppVersion();
  } catch (err) {
    throw err;
  }
}
