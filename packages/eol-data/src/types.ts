/**
 * Represents a single release cycle from endoflife.date
 */
export interface EolCycle {
  cycle: string;
  releaseDate?: string;
  eol: string | boolean;
  /** Optional vendor extended/ESM support end date (e.g. Ubuntu ESM, Debian ELTS) */
  extendedEol?: string;
  latest?: string;
  lts?: boolean;
}

/**
 * CI/Workflow action deprecation item
 */
export interface GithubActionDeprecation {
  action: string;
  version: string;
  deprecatedAt: string;
  reason?: string;
  replacement?: string;
}

/**
 * CI workflow runner image deprecation item
 */
export interface GithubActionRunnerDeprecation {
  runner: string;
  deprecatedAt: string;
  reason?: string;
  replacement?: string;
}

/**
 * CI Action deprecation lookup result
 */
export interface ActionDeprecationResult extends GithubActionDeprecation {
  isDeprecated: boolean;
}

/**
 * CI Runner deprecation lookup result
 */
export interface RunnerDeprecationResult extends GithubActionRunnerDeprecation {
  isDeprecated: boolean;
}

/**
 * Full vendored EOL snapshot schema with provenance metadata
 */
export interface EolSnapshot {
  version: string;
  schemaVersion?: string;
  id?: string;
  source?: string;
  fetchDate?: string;
  upstreamCommit?: string;
  checksum?: string;
  generatedAt: string;
  runtimes: Record<string, EolCycle[]>;
  operatingSystems: Record<string, EolCycle[]>;
  githubActions: GithubActionDeprecation[];
  runnerDeprecations?: GithubActionRunnerDeprecation[];
}

/**
 * Result of staleness validation
 */
export interface StalenessWarning {
  isStale: boolean;
  ageDays: number;
  generatedAt: string;
  warning?: string;
}

/**
 * Result of querying runtime/image EOL status (legacy compatibility)
 */
export interface RuntimeEolResult {
  product: string;
  version: string;
  cycle: string;
  eolDate: string | boolean;
  extendedEol?: string;
  isEol: boolean;
  daysRemaining: number | null;
  lts?: boolean;
}

export type EolSupportStatus = 'eol' | 'supported' | 'unknown';

export type EolUnknownReason =
  'missing_product' | 'missing_cycle' | 'stale_snapshot' | 'unresolvable_tag';

/**
 * Full first-class EOL resolution result including unknown state and provenance
 */
export interface RuntimeEolResolution {
  status: EolSupportStatus;
  product: string;
  version: string;
  cycle?: string;
  eolDate?: string | boolean;
  extendedEol?: string;
  daysRemaining: number | null;
  lts?: boolean;
  snapshotId: string;
  snapshotFetchDate: string;
  unknownReason?: EolUnknownReason;
}
