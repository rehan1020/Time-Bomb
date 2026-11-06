/**
 * Represents a single release cycle from endoflife.date
 */
export interface EolCycle {
  cycle: string;
  releaseDate?: string;
  eol: string | boolean;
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
 * CI Action deprecation lookup result
 */
export interface ActionDeprecationResult extends GithubActionDeprecation {
  isDeprecated: boolean;
}

/**
 * Full vendored EOL snapshot schema
 */
export interface EolSnapshot {
  version: string;
  generatedAt: string;
  runtimes: Record<string, EolCycle[]>;
  operatingSystems: Record<string, EolCycle[]>;
  githubActions: GithubActionDeprecation[];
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
 * Result of querying runtime/image EOL status
 */
export interface RuntimeEolResult {
  product: string;
  version: string;
  cycle: string;
  eolDate: string | boolean;
  isEol: boolean;
  daysRemaining: number | null;
  lts?: boolean;
}
