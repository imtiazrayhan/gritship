// A sample to guide Beacon's first reads. A route inferred from a path and a claim in copy
// both need checking against the router and the implementation.
import fs from 'node:fs';
import path from 'node:path';
import { pieces } from './html';
import { sourceBytes } from './places';
import { redact } from './redact';

const roots = [
  'site',
  'docs',
  'public',
  'pages',
  'app',
  'src/pages',
  'src/app',
  'src/routes',
  'content',
  'src/content',
];
const skip =
  /^(?:admin|private|drafts?|internal|account|dashboard|api|dist|node_modules|build|vendor|test|tests|fixtures|components)$/i;

function candidates(root: string) {
  const files = ['index.html'];
  const dirs = [...roots];
  let left = 512;
  for (const dir of dirs) {
    if (!left) break;
    try {
      const place = path.join(root, dir);
      if (fs.realpathSync(place) !== place || !fs.lstatSync(place).isDirectory()) continue;
      const entries = fs.opendirSync(place);
      try {
        while (left) {
          const entry = entries.readSync();
          if (!entry) break;
          left--;
          const name = entry.name;
          const file = dir + '/' + name;
          if (file.length > 140 || skip.test(name.split('.')[0]!)) continue;
          if (entry.isDirectory() && /^[a-z0-9][\w-]*$/i.test(name) && dirs.length < 32)
            dirs.push(file);
          if (
            entry.isFile() &&
            /^[a-z0-9][\w-]*\.(?:html?|mdx?|astro|jsx?|tsx?|vue)$/i.test(name) &&
            (!/\.[jt]sx?$/.test(name) || /^(?:src\/)?(?:pages\/|app\/(?:.*\/)?page\.)/.test(file))
          )
            files.push(file);
        }
      } finally {
        entries.closeSync();
      }
    } catch {
      // A repository will have only a few of these layouts.
    }
  }
  return files.map((file) => {
    const route =
      '/' +
      file
        .replace(/^(?:src\/)?(?:site|public|app|pages|routes|content)\//, '')
        .replace(/\.\w+$/, '')
        .replace(/(?:^|\/)(?:index|page)$/, '');
    return { file, route };
  });
}

function excerpt(value: string, size: number) {
  const text = value.replace(/\s+/g, ' ').trim();
  if (
    !text ||
    text.length > size ||
    /[@<>{}\p{C}]|https?:\/\/|password|api[_ -]?key|secret|token/iu.test(text) ||
    redact(text) !== text
  )
    return '';
  return text;
}

function details(file: string, text: string) {
  if (/^(?:draft:\s*true|published:\s*false|robots:\s*noindex)/im.test(text)) return;
  let heading = '';
  let title = '';
  let claim = '';
  const consider = (line: string) => {
    if (!claim && /\d|\b(?:requires?|includes?|supports?|available|free|limited)\b/i.test(line))
      claim = excerpt(line, 150);
  };
  if (/\.mdx?$/.test(file)) {
    let code = false;
    for (const line of text.split('\n')) {
      if (/^\s*(?:~~~|\x60\x60\x60)/.test(line)) code = !code;
      if (code || /^\s/.test(line)) continue;
      if (line.startsWith('# ')) heading ||= excerpt(line.slice(2), 100);
      else if (heading && !line.startsWith('#')) consider(line);
    }
  } else {
    let tag = '';
    let words = '';
    for (const part of pieces(text)) {
      if (part.kind === 'words') {
        if (tag && (!part.of || part.of === 'title')) words += part.words;
      } else if (part.kind === 'open' && ['title', 'h1', 'p', 'li'].includes(part.name)) {
        tag = part.name;
        words = '';
      } else if (part.kind === 'close' && tag === part.name) {
        if (tag === 'h1') heading ||= excerpt(words, 100);
        else if (tag === 'title') title ||= excerpt(words, 100);
        else consider(words);
        tag = '';
      }
    }
  }
  if (!heading && !title) return;
  return { heading: heading || title, claim: claim || undefined };
}

function intent(text: string) {
  if (/\b(prices?|pricing|plans?|compare|costs?)\b/i.test(text)) return 'compare plans';
  if (/\b(install|setup|set up|quickstart|getting started|download)\b/i.test(text))
    return 'get started';
  if (/\b(troubleshoot|fix|error)\b/i.test(text)) return 'resolve a problem';
  if (/\b(docs|guides?|how to|tutorial)\b/i.test(text)) return 'complete a task';
  return 'unclear';
}

export function pageMap(
  clone: string,
  page?: string,
  archive?: readonly { file: string; route: string }[],
): string {
  try {
    if (!fs.lstatSync(clone).isDirectory()) return '';
    const root = fs.realpathSync(clone);
    const target = page && new URL(page).pathname.replace(/\/$/, '');
    const rank = (route: string) =>
      route === target ? 0 : route === '/' ? 1 : intent(route) === 'unclear' ? 3 : 2;
    const choices = (archive ? [...archive] : candidates(root)).sort(
      (a, b) => rank(a.route) - rank(b.route) || a.file.localeCompare(b.file),
    );
    const headings = new Map<string, string>();
    const rows: string[] = [];
    let budget = 4096;
    for (const { file, route } of choices.slice(0, 24)) {
      if (rows.length === 12) break;
      if (redact(file) !== file) continue;
      const bytes = sourceBytes(root, file, 64 * 1024);
      const info = bytes && details(file, bytes.toString('utf8'));
      if (!info) continue;
      const key = info.heading.toLowerCase();
      const row = JSON.stringify({
        file,
        route,
        intent: intent(info.heading + ' ' + route),
        ...info,
        sameHeading: headings.get(key),
      });
      if (row.length + 1 > budget) break;
      budget -= row.length + 1;
      rows.push(row);
      headings.set(key, file);
    }
    return rows.join('\n');
  } catch {
    return '';
  }
}
