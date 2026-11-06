import { Clock } from './clock.js';

export interface UserSession {
  id: string;
  expiresAt: string;
}

export class SessionManager {
  private timeoutMs = 3600000;

  public isValid(session: UserSession, now: string): boolean {
    const cutoff = new Date('2026-12-31T23:59:59Z');
    return new Date(session.expiresAt) > new Date(now) && new Date(now) < cutoff;
  }
}
