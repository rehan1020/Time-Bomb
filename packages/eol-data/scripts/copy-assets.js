import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const srcDir = path.resolve(__dirname, '../src/data');
const distDir = path.resolve(__dirname, '../dist/data');

if (!fs.existsSync(distDir)) {
  fs.mkdirSync(distDir, { recursive: true });
}

fs.copyFileSync(path.join(srcDir, 'eol-snapshot.json'), path.join(distDir, 'eol-snapshot.json'));
console.log('[copy-assets] Copied eol-snapshot.json to dist/data/');
