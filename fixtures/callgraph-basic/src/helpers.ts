import pkg from '../package.json';

export function getAppVersion(): string {
  return pkg.version;
}

export function auditTrail(event: string): void {
  // TODO(2026-06-01): migrate audit storage
  void event;
}
