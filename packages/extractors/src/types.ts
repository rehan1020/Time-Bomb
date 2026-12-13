import { Node, Edge, Diagnostic } from '@rehan-shashi/timebomb-schema';
import { ParsedFile } from '@rehan-shashi/timebomb-parsers';
import { TimebombConfig } from '@rehan-shashi/timebomb-core';

export interface ExtractionResult {
  nodes: Node[];
  edges: Edge[];
  diagnostics?: Diagnostic[];
}

export interface ExtractorContext {
  files: ParsedFile[];
  config: TimebombConfig;
}

export interface Extractor {
  readonly name: string;
  extract(context: ExtractorContext): ExtractionResult;
}
