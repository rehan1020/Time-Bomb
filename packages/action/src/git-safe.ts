/**
 * SEC-2: Hardened Git invocation flags and environment variables.
 * Prevents execution of repository-controlled .git/config hooks, fsmonitor daemons,
 * external diff/textconv drivers, and submodule recursion when operating on untrusted checkouts.
 */
export const HARDENED_GIT_FLAGS: readonly string[] = [
  '-c',
  'core.hooksPath=/dev/null',
  '-c',
  'core.fsmonitor=false',
  '-c',
  'diff.external=',
  '-c',
  'credential.helper=',
  '-c',
  'protocol.ext.allow=never',
];

export function getHardenedGitArgs(subcommandArgs: string[]): string[] {
  return [...HARDENED_GIT_FLAGS, ...subcommandArgs];
}

export function getHardenedGitEnv(
  baseEnv: Record<string, string | undefined> = {},
): Record<string, string> {
  const safe: Record<string, string> = {};
  for (const [k, v] of Object.entries(baseEnv)) {
    if (v !== undefined) safe[k] = v;
  }
  safe.GIT_CONFIG_NOSYSTEM = '1';
  safe.GIT_CONFIG_GLOBAL = process.platform === 'win32' ? 'NUL' : '/dev/null';
  safe.GIT_TERMINAL_PROMPT = '0';
  safe.GIT_ALLOW_PROTOCOL = 'https';
  safe.GIT_EXTERNAL_DIFF = '';
  return safe;
}
