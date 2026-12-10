#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function collectMarkdownFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectMarkdownFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      out.push(full);
    }
  }
  return out;
}

export function checkDocsLinks() {
  const roots = [
    'README.md',
    'CONTRIBUTING.md',
    'SECURITY.md',
    'SUPPORT.md',
    'CODE_OF_CONDUCT.md',
    'THIRD_PARTY_NOTICES.md',
  ]
    .map((f) => path.join(REPO_ROOT, f))
    .filter((f) => fs.existsSync(f));

  const mdFiles = [
    ...roots,
    ...collectMarkdownFiles(path.join(REPO_ROOT, 'docs')),
    ...collectMarkdownFiles(path.join(REPO_ROOT, 'policies')),
  ];

  const broken = [];
  let checkedCount = 0;

  for (const filePath of mdFiles) {
    const raw = fs.readFileSync(filePath, 'utf-8');
    // Strip fenced code blocks so code examples don't false-match links
    const withoutCode = raw.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]+`/g, '');
    const regex = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    let m;
    while ((m = regex.exec(withoutCode)) !== null) {
      const target = m[1];
      if (
        !target ||
        target.startsWith('http://') ||
        target.startsWith('https://') ||
        target.startsWith('mailto:') ||
        target.startsWith('#')
      ) {
        continue;
      }
      checkedCount += 1;
      const cleanTarget = target.split('#')[0].split('?')[0];
      if (!cleanTarget) continue;
      const resolved = cleanTarget.startsWith('/')
        ? path.join(REPO_ROOT, cleanTarget.slice(1))
        : path.resolve(path.dirname(filePath), cleanTarget);

      if (!fs.existsSync(resolved)) {
        const relFile = path.relative(REPO_ROOT, filePath).replace(/\\/g, '/');
        broken.push(`${relFile}: broken link -> ${target}`);
      }
    }
  }

  if (broken.length > 0) {
    throw new Error(`Found ${broken.length} broken doc link(s):\n${broken.join('\n')}`);
  }
  return { filesChecked: mdFiles.length, linksChecked: checkedCount };
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile)) {
  try {
    const res = checkDocsLinks();
    console.log(`LINKS_OK (${res.linksChecked} links across ${res.filesChecked} markdown files)`);
  } catch (err) {
    console.error('[check-docs-links] FAILED:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
