import { Diagnostic, Finding } from '@rehan-shashi/timebomb-schema';
import { ParsedFile } from '@rehan-shashi/timebomb-parsers';
import { TimebombClock, TimebombConfig } from '@rehan-shashi/timebomb-core';
import type { EolSnapshot } from '@rehan-shashi/timebomb-eol-data';

export interface DetectorContext {
  files: ParsedFile[];
  clock: TimebombClock;
  config?: TimebombConfig;
  diagnostics?: Diagnostic[];
  eolSnapshot?: EolSnapshot;
}

export interface Detector {
  readonly id: string;
  readonly name: string;
  readonly defaultConfidence: 'exact' | 'heuristic';
  readonly experimental?: boolean;
  detect(context: DetectorContext): Finding[];
}
