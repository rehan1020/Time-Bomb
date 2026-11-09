import { Node, Environment, NodeType } from '@timebomb/schema';

const ENV_WEIGHTS: Record<Environment, number> = {
  prod: 1.0,
  unknown: 0.7,
  dev: 0.4,
  test: 0.2,
};

const TYPE_WEIGHTS: Record<NodeType, number> = {
  endpoint: 1.0,
  service: 0.9,
  cert: 0.9,
  key: 0.9,
  external: 0.8,
  image: 0.8,
  dependency: 0.7,
  module: 0.6,
  cron: 0.7,
  env: 0.6,
  flag: 0.5,
  job: 0.4,
  workflow: 0.3,
  function: 0.5,
};

export interface CriticalityOptions {
  isEntryPoint?: boolean;
  reachesEntryPoint?: boolean;
}

/**
 * Calculates a normalized criticality score [0.0 - 1.0] for a graph node.
 * Evaluates environment (prod vs dev/test) and entry-point tagging.
 */
export function calculateNodeCriticality(node: Node, options?: CriticalityOptions): number {
  const envWeight = ENV_WEIGHTS[node.env] ?? 0.5;
  let typeWeight = TYPE_WEIGHTS[node.type] ?? 0.5;

  if (
    (options?.isEntryPoint || options?.reachesEntryPoint || node.type === 'endpoint') &&
    typeWeight < 0.9
  ) {
    typeWeight = Math.max(typeWeight, 0.85);
  }

  // Composite criticality = 60% type/entrypoint importance + 40% environment
  const score = typeWeight * 0.6 + envWeight * 0.4;
  return Math.round(score * 100) / 100;
}
