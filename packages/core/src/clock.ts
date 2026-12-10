import { parseStrictIsoInstant } from './datetime.js';

/**
 * Thrown when an invalid `--now` timestamp or time argument is supplied.
 */
export class InvalidTimeArgumentError extends Error {
  public readonly exitCode = 2;
  constructor(message: string) {
    super(message);
    this.name = 'InvalidTimeArgumentError';
  }
}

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
   * Date-only strings mean 00:00:00.000Z; timestamps without Z or explicit offset are rejected.
   */
  constructor(simulatedNow?: string | Date) {
    if (simulatedNow !== undefined && simulatedNow !== '') {
      this.simulated = true;
      if (typeof simulatedNow === 'string') {
        const res = parseStrictIsoInstant(simulatedNow);
        if (!res.ok) {
          throw new InvalidTimeArgumentError(
            `Invalid --now timestamp "${simulatedNow}" (${res.reason}). Expected YYYY-MM-DD or full ISO-8601 with Z or explicit offset.`,
          );
        }
        this.isoString = res.iso;
        this.timestampMs = res.utcMs;
      } else {
        if (isNaN(simulatedNow.getTime())) {
          throw new InvalidTimeArgumentError(
            `Invalid simulated clock Date provided to TimebombClock.`,
          );
        }
        this.isoString = simulatedNow.toISOString();
        this.timestampMs = simulatedNow.getTime();
      }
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
