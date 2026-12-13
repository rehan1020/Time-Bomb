import { Node, Environment, NodeType } from '@rehan-shashi/timebomb-schema';

const ENV_WEIGHTS_PCT: Record<Environment, number> = {
  prod: 100,
  unknown: 70,
  dev: 40,
  examples: 30,
  vendor: 25,
  test: 20,
  docs: 15,
  generated: 10,
};

const TYPE_WEIGHTS_PCT: Record<NodeType, number> = {
  endpoint: 100,
  service: 90,
  cert: 90,
  key: 90,
  external: 80,
  image: 80,
  dependency: 70,
  module: 60,
  cron: 70,
  env: 60,
  flag: 50,
  job: 40,
  workflow: 30,
  function: 50,
};

export interface CriticalityOptions {
  isEntryPoint?: boolean;
  reachesEntryPoint?: boolean;
}

/**
 * Calculates a normalized criticality score in integer hundredths [0..100] (DET-3).
 */
export function calculateNodeCriticalityHundredths(
  node: Node,
  options?: CriticalityOptions,
): number {
  const envWeight = ENV_WEIGHTS_PCT[node.env] ?? 50;
  let typeWeight = TYPE_WEIGHTS_PCT[node.type] ?? 50;

  if (
    (options?.isEntryPoint || options?.reachesEntryPoint || node.type === 'endpoint') &&
    typeWeight < 90
  ) {
    typeWeight = Math.max(typeWeight, 85);
  }

  // Composite criticality = 60% type/entrypoint importance + 40% environment (in basis points 0..10000)
  const bp = typeWeight * 60 + envWeight * 40;
  // Integer half-up rounding to hundredths
  return Math.trunc((bp + 50) / 100);
}

/**
 * Calculates a normalized criticality score [0.0 - 1.0] for a graph node.
 * Derived deterministically from integer hundredths arithmetic.
 */
export function calculateNodeCriticality(node: Node, options?: CriticalityOptions): number {
  return calculateNodeCriticalityHundredths(node, options) / 100;
}
