/**
 * Deterministic Clock for Timebomb.
 *
 * Invariant: Never call Date.now() or new Date() outside this module.
 * All detectors, extractors, and reports query time strictly through TimebombClock.
 */
export class TimebombClock {
  private readonly simulated: boolean;
  private readonly isoString: string;
  private readonly timestampMs: number;

  /**
   * Initializes the clock.
   * If simulatedNow is provided (from --now), time is frozen to that exact instant.
   * If omitted, the creation time is captured once and remains frozen for the entire scan run.
   */
  constructor(simulatedNow?: string | Date) {
    if (simulatedNow) {
      this.simulated = true;
      const parsed = typeof simulatedNow === 'string' ? new Date(simulatedNow) : simulatedNow;
      if (isNaN(parsed.getTime())) {
        throw new Error(
          `Invalid simulated clock timestamp provided to TimebombClock: "${simulatedNow}"`,
        );
      }
      this.isoString = parsed.toISOString();
      this.timestampMs = parsed.getTime();
    } else {
      this.simulated = false;
      const initial = new Date();
      this.isoString = initial.toISOString();
      this.timestampMs = initial.getTime();
    }
  }

  /**
   * Returns whether this clock instance is running in simulated time (--now).
   */
  public isSimulated(): boolean {
    return this.simulated;
  }

  /**
   * Returns the current ISO 8601 UTC timestamp string.
   */
  public nowIso(): string {
    return this.isoString;
  }

  /**
   * Returns a new Date instance corresponding to the current clock time.
   */
  public nowDate(): Date {
    return new Date(this.timestampMs);
  }

  /**
   * Returns milliseconds elapsed since Unix epoch.
   */
  public nowMs(): number {
    return this.timestampMs;
  }
}

/**
 * Creates a TimebombClock from an optional CLI flag or environment parameter.
 */
export function createClock(nowFlag?: string): TimebombClock {
  return new TimebombClock(nowFlag);
}
