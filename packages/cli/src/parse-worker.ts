import { parentPort, workerData } from 'node:worker_threads';
import { parseFile, ParsedFile } from '@rehan-shashi/timebomb-parsers';

interface WorkerTaskInput {
  items: Array<{ path: string; relativePath: string; content: string }>;
  maxLines?: number;
  maxBytes?: number;
}

const input = workerData as WorkerTaskInput;
const results: ParsedFile[] = [];

for (const item of input.items) {
  results.push(
    parseFile(item.path, item.content, {
      relativePath: item.relativePath,
      maxLines: input.maxLines,
      maxBytes: input.maxBytes,
    }),
  );
}

parentPort?.postMessage(results);
