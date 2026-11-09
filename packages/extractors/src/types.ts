import { Node, Edge, Diagnostic } from '@timebomb/schema';
import { ParsedFile } from '@timebomb/parsers';
import { TimebombConfig } from '@timebomb/core';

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
