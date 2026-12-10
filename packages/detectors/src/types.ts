import { Diagnostic, Finding } from '@timebomb/schema';
import { ParsedFile } from '@timebomb/parsers';
import { TimebombClock, TimebombConfig } from '@timebomb/core';

export interface DetectorContext {
  files: ParsedFile[];
  clock: TimebombClock;
  config?: TimebombConfig;
  diagnostics?: Diagnostic[];
}

export interface Detector {
  readonly id: string;
  readonly name: string;
  readonly defaultConfidence: 'exact' | 'heuristic';
  readonly experimental?: boolean;
  detect(context: DetectorContext): Finding[];
}
