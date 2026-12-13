export * from './types.js';
export * from './runner.js';
export * from './git-safe.js';

export interface ActionMetadata {
  name: string;
  version: string;
  description: string;
}

export function getActionMetadata(): ActionMetadata {
  return {
    name: '@rehan-shashi/timebomb-action',
    version: '1.0.0',
    description: 'GitHub Action wrapper for Timebomb diff and PR commenting',
  };
}
