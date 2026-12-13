import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import {
  TimebombGraph,
  stableStringify,
  compareCodepoints,
  sanitizeLoneSurrogates,
} from '@rehan-shashi/timebomb-schema';

async function writeChunk(stream: fs.WriteStream, chunk: string): Promise<void> {
  if (!stream.write(chunk, 'utf-8')) {
    await once(stream, 'drain');
  }
}

function indentBlock(text: string, indent: string): string {
  return text.split('\n').join(`\n${indent}`);
}

/**
 * Streams a TimebombGraph JSON artifact atomically via a temporary file + rename
 * while preserving byte-identical output to `stableStringify(graph, 2)` across 100k+ nodes.
 */
export async function writeGraphStreaming(graph: TimebombGraph, outPath: string): Promise<void> {
  const dir = path.dirname(outPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${outPath}.tmp.${process.pid}`;
  const stream = fs.createWriteStream(tmpPath, { encoding: 'utf-8' });

  try {
    const rec = graph as unknown as Record<string, unknown>;
    const topKeys = Object.keys(rec)
      .filter((k) => rec[k] !== undefined)
      .sort(compareCodepoints);

    await writeChunk(stream, '{\n');

    for (let kIdx = 0; kIdx < topKeys.length; kIdx++) {
      const key = topKeys[kIdx]!;
      const isLastKey = kIdx === topKeys.length - 1;
      const comma = isLastKey ? '' : ',';
      const safeKeyStr = stableStringify(sanitizeLoneSurrogates(key));

      if (key === 'nodes' || key === 'edges') {
        const arr = (rec[key] as unknown[]) ?? [];
        if (arr.length === 0) {
          await writeChunk(stream, `  ${safeKeyStr}: []${comma}\n`);
        } else {
          await writeChunk(stream, `  ${safeKeyStr}: [\n`);
          for (let i = 0; i < arr.length; i++) {
            const itemStr = indentBlock(stableStringify(arr[i], 2), '    ');
            const itemComma = i === arr.length - 1 ? '' : ',';
            await writeChunk(stream, `    ${itemStr}${itemComma}\n`);
          }
          await writeChunk(stream, `  ]${comma}\n`);
        }
      } else {
        const valStr = indentBlock(stableStringify(rec[key], 2), '  ');
        await writeChunk(stream, `  ${safeKeyStr}: ${valStr}${comma}\n`);
      }
    }

    await writeChunk(stream, '}');
    stream.end();
    await once(stream, 'finish');
    fs.renameSync(tmpPath, outPath);
  } catch (err) {
    stream.destroy();
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup failures
    }
    throw err;
  }
}
