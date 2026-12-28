import fs from 'node:fs';
import path from 'node:path';
import type { Article, Editorial, EditorialSearch } from '../../shared/beacon';
import type { Task } from '../../shared/board';
import { pieces } from './html';
import { sourceBytes } from './places';
import { redact } from './redact';
import { shift } from './searchConsole';

const directories = new Set([
  'site',
  'docs',
  'public',
  'pages',
  'app',
  'content',
  'blog',
  'posts',
  'articles',
  '_posts',
  'src',
  'routes',
]);
const privateName =
  /^(?:private|drafts?|internal|admin|api|dashboard|account|node_modules|vendor|dist|build|tests?|fixtures|components|layouts|templates|assets|includes|partials|readme|contributing|license|security|agents|changelog)$/i;
const fileTypes = /\.(?:mdx?|markdown|html?|astro|vue|[jt]sx?)$/i;

function routeOf(value: string) {
  return (
    value
      .replace(fileTypes, '')
      .replace(/\/(?:index|_index)$/i, '')
      .replace(/\/+$/, '') || '/'
  );
}

function day(value?: string) {
  const date = value?.match(/^\d{4}-\d\d-\d\d\b|^\d{4}-\d\d-\d\dT/)?.[0].slice(0, 10);
  return date && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date)
    ? date
    : undefined;
}

function parse(file: string, text: string) {
  const md = /\.(?:mdx?|markdown)$/i.test(file);
  const fields = new Map<string, string>();
  const links = new Set<string>();
  let truncated = false;
  const add = (href: string) => {
    if (links.size >= 128) truncated = true;
    else if (href.length <= 512 && !/^[?#]/.test(href)) links.add(href);
  };
  let heading = '',
    title = '',
    h1 = false;
  if (md) {
    const lines = text.split(/\r?\n/);
    let start = 0;
    if (lines[0]?.trim() === '---' || lines[0]?.trim() === '+++') {
      const end = lines.findIndex((line, i) => i > 0 && line.trim() === lines[0]!.trim());
      if (end < 0 || end > 300) return;
      for (const raw of lines.slice(1, end)) {
        const found = /^\s*([\w-]+)\s*[:=](.*)$/.exec(raw);
        if (found)
          fields.set(found[1]!.toLowerCase(), found[2]!.trim().replace(/^["']|["']$/g, ''));
      }
      start = end + 1;
    }
    if (
      ['draft', 'private', 'noindex'].some((k) => /^(true|yes|1)\b/i.test(fields.get(k) ?? '')) ||
      /^(false|no|0)\b/i.test(fields.get('published') ?? '') ||
      /noindex/i.test(fields.get('robots') ?? '') ||
      /^(draft|private)$/i.test(fields.get('status') ?? '')
    )
      return;
    const body: string[] = [];
    let fence = '';
    for (let i = start; i < lines.length; i++) {
      const line = lines[i]!;
      const code = /^\s*(~~~|\x60\x60\x60)/.exec(line)?.[1];
      if (code) {
        if (!fence) fence = code;
        else if (code === fence) fence = '';
        continue;
      }
      if (fence || /^(?: {4}|\t)/.test(line)) continue;
      body.push(line);
    }
    text = body
      .join('\n')
      .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
      .replace(/\x60[^\x60\n]*\x60/g, '');
    heading = /^#\s+([^\n]+)/m.exec(text)?.[1] ?? '';
    for (const m of text.matchAll(/(?<!!)\[[^\]\n[]{0,300}\]\(\s*<?([^\s)>]{1,512})/g)) add(m[1]!);
  }
  for (const part of pieces(text)) {
    if (part.kind === 'open') {
      if (part.name === 'h1') h1 = true;
      if (part.name === 'a' && part.at.href) add(part.at.href);
      if (part.name === 'meta') {
        const name = (part.at.name ?? part.at.property ?? '').toLowerCase();
        const content = part.at.content ?? '';
        if (/^(robots|googlebot)$/.test(name) && /\b(noindex|none)\b/i.test(content)) return;
        if (name === 'article:modified_time' || name === 'article:published_time')
          fields.set(name, content);
      }
    } else if (part.kind === 'close' && part.name === 'h1') h1 = false;
    else if (part.kind === 'words') {
      if (part.of === 'title' && !title) title = part.words;
      if (h1 && !part.of && heading.length < 180) heading += part.words;
    }
  }
  const label = (fields.get('title') || heading || title).replace(/\s+/g, ' ').trim();
  if (
    !label ||
    /[@<>{}\p{C}]|https?:\/\/|password|api[_ -]?key|secret|token/iu.test(label) ||
    redact(label) !== label
  )
    return;
  const date = [
    'lastmod',
    'updated',
    'updatedate',
    'updatedat',
    'modified',
    'article:modified_time',
    'date',
    'pubdate',
    'publishedat',
    'article:published_time',
  ]
    .map((k) => day(fields.get(k)))
    .find(Boolean);
  const base =
    '/' +
    file
      .replace(/^(?:src\/)?(?:site|public|app|pages|routes|content)\//, '')
      .replace(/^_posts\//, '');
  const slug = fields.get('slug');
  const explicit = fields.get('permalink') || fields.get('url');
  const source =
    explicit ||
    (slug && !slug.includes('/') ? path.posix.join(path.posix.dirname(base), slug) : base);
  if (
    !/^\/(?!\/)[\p{L}\p{N}._/-]*$/u.test(source) ||
    source.length > 260 ||
    source.split('/').some((s) => s.startsWith('.') || privateName.test(s)) ||
    redact(source) !== source
  )
    return;
  const route = routeOf(source.replace(/^(.*)\/page\.[jt]sx?$/, '$1'));
  const article: Article = {
    title: label.slice(0, 180),
    route,
    file,
    date,
    incoming: [],
    outgoing: [],
  };
  return {
    article,
    links,
    truncated,
    base:
      explicit ??
      (route !== '/' && /\/(?:_?index\.\w+|page\.[jt]sx?)$/.test(file) ? route + '/' : route),
  };
}

// Walk known content roots without running a build or following links. Yield between
// batches so large collections cannot monopolize Electron's main process.
export async function inventory(
  clone: string,
  live: string | null,
): Promise<Pick<Editorial, 'pages' | 'partial'>> {
  const rows: NonNullable<ReturnType<typeof parse>>[] = [];
  const dirs = [''];
  let partial = false,
    entries = 0,
    remaining = 64 * 1024 * 1024,
    links = 0;
  let root: string;
  try {
    if (!fs.lstatSync(clone).isDirectory()) return { pages: [], partial: true };
    root = fs.realpathSync(clone);
  } catch {
    return { pages: [], partial: true };
  }
  scan: for (const dir of dirs) {
    try {
      const folder = path.join(root, dir);
      if (fs.realpathSync(folder) !== folder) {
        partial = true;
        continue;
      }
      for await (const entry of await fs.promises.opendir(folder)) {
        if (++entries > 40000 || rows.length >= 4000 || remaining <= 0 || links > 50000) {
          partial = true;
          break scan;
        }
        if (entries % 24 === 0) await new Promise<void>((resolve) => setImmediate(resolve));
        const name = entry.name;
        const file = dir ? dir + '/' + name : name;
        if (
          file.length > 240 ||
          !(
            /^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u.test(name) ||
            name === '_posts' ||
            name === '_index.md'
          ) ||
          privateName.test(name.split('.')[0]!) ||
          redact(file) !== file
        )
          continue;
        if (entry.isDirectory()) {
          if ((dir && dir !== 'src') || directories.has(name)) dirs.push(file);
          continue;
        }
        if (!entry.isFile() || !fileTypes.test(file) || dir === 'src') continue;
        if (!dir && !/^(?:index\.\w+|.+\.html?)$/i.test(file)) continue;
        if (/\.[jt]sx?$/i.test(file) && !/^(?:src\/)?(?:pages\/|app\/(?:.*\/)?page\.)/.test(file))
          continue;
        const bytes = sourceBytes(root, file, Math.min(remaining, 256 * 1024));
        if (!bytes) {
          partial = true;
          continue;
        }
        remaining -= bytes.length;
        const row = parse(file, bytes.toString('utf8'));
        if (!row) continue;
        partial ||= row.truncated;
        links += row.links.size;
        rows.push(row);
      }
    } catch {
      partial = true;
    }
  }
  const pages = rows.map((r) => r.article).sort((a, b) => a.file.localeCompare(b.file));
  const routes = new Map<string, Article>();
  const files = new Map<string, Article>();
  for (const page of pages) {
    const existing = routes.get(page.route);
    if (existing) {
      existing.ambiguous = true;
      page.ambiguous = true;
    }
    routes.set(page.route, page);
    files.set(page.file, page);
  }
  const host = live ? new URL(live).hostname : null;
  for (const { article, links, base } of rows) {
    if (article.ambiguous) continue;
    for (const href of links) {
      if (!href || href.includes('\\')) continue;
      try {
        const url = new URL(href, 'https://' + (host ?? 'archive.invalid') + base);
        if (
          !/^https?:$/.test(url.protocol) ||
          url.username ||
          url.password ||
          url.port ||
          url.hostname !== (host ?? 'archive.invalid') ||
          (!host && /^(?:\w+:|\/\/)/.test(href))
        )
          continue;
        const relative = href.split(/[?#]/)[0]!;
        const file =
          /^[^/:]+(?:\/|$)/.test(relative) && /\.(mdx?|markdown)$/i.test(relative)
            ? files.get(path.posix.join(path.posix.dirname(article.file), relative))
            : undefined;
        const target = file ?? routes.get(routeOf(decodeURIComponent(url.pathname)));
        if (
          !target ||
          target === article ||
          target.ambiguous ||
          article.outgoing.includes(target.route)
        )
          continue;
        article.outgoing.push(target.route);
        target.incoming.push(article.route);
      } catch {
        continue;
      }
    }
  }
  return { pages, partial };
}

// A short review queue. A change in traffic, an old date or a missing static
// link is a reason to inspect a page, never evidence that the copy is wrong.
export function calendar(
  pages: Article[],
  search: EditorialSearch,
  tasks: Task[],
  now: Date,
): Editorial['weeks'] {
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const start = [
    monday.getFullYear(),
    String(monday.getMonth() + 1).padStart(2, '0'),
    String(monday.getDate()).padStart(2, '0'),
  ].join('-');
  const weeks: Editorial['weeks'] = [];
  const add = (item: Omit<Editorial['weeks'][number], 'start'>) => {
    if (weeks.length < 4) weeks.push({ start: shift(start, 7 * weeks.length), ...item });
  };
  const existing = tasks.filter((t) => t.kind === 'content' && !t.outside);
  const open = existing
    .filter((t) => !t.closed && !t.forged?.ok)
    .sort((a, b) => a.priority.localeCompare(b.priority) || a.id - b.id);
  const queue = (task: Task) =>
    add({
      task: task.id,
      title: task.title,
      why:
        task.priority === 'p1'
          ? 'Urgent content task on the board.'
          : 'Continue the open content task before adding similar work.',
    });
  open.filter((t) => t.priority === 'p1').forEach(queue);
  const covered = new Set<string>();
  for (const t of existing) {
    if (t.closed?.as === 'done' || search.results.some((r) => r.task === t.id)) continue;
    // Only match complete file paths, including the file in a file:line citation.
    for (const part of t.evidence.split(/[\s[\](),;'"<>]+/)) {
      const value = part.replace(/:\d+(:\d+)?$/, '');
      covered.add(value);
      if (/^https?:\/\//.test(value) && URL.canParse(value))
        covered.add(routeOf(new URL(value).pathname));
    }
  }
  const eligible = pages.filter(
    (p) => !p.ambiguous && !covered.has(p.file) && !covered.has(p.route),
  );
  const routes = new Map(eligible.map((p) => [p.route, p]));
  const history = new Map(
    search.results
      .slice()
      .reverse()
      .map((r) => [routeOf(new URL(r.page).pathname), r]),
  );
  for (const [route, change] of history) if (shift(change.event, 28) > start) routes.delete(route);
  const impact = (entry: EditorialSearch['changes'][number]) =>
    Math.abs(entry.after.clicks - entry.before.clicks);
  for (const { page, before, after, end } of [...search.changes].sort(
    (a, b) => impact(b) - impact(a),
  )) {
    if (weeks.length === 4) break;
    const route = routeOf(new URL(page).pathname);
    const item = routes.get(route);
    if (!item || covered.has(page)) continue;
    const result = history.get(route);
    const action =
      after.clicks - before.clicks >= Math.max(3, before.clicks * 0.2)
        ? 'Check for a useful follow-up'
        : after.clicks < before.clicks
          ? 'Investigate fewer clicks'
          : 'Review click-through rate';
    const lesson = result
      ? (result.after.clicks > result.before.clicks
          ? ' Keep the answer readers found after task #'
          : ' Try a different approach from task #') +
        result.task +
        '.'
      : '';
    add({
      file: item.file,
      title: action + ' · ' + item.title,
      why:
        'Two weeks through ' +
        end +
        '. Clicks ' +
        before.clicks +
        ' → ' +
        after.clicks +
        ', impressions ' +
        before.impressions +
        ' → ' +
        after.impressions +
        '.' +
        lesson,
    });
    routes.delete(route);
  }
  open.filter((t) => t.priority !== 'p1').forEach(queue);
  const available = [...routes.values()].filter((p) => p.route !== '/');
  for (const article of available) {
    if (weeks.length === 4) break;
    if (article.incoming.length) continue;
    const terms = new Set(article.title.toLowerCase().match(/[\p{L}\d]{4,}/gu));
    const related = pages.find(
      (p) =>
        p !== article &&
        !p.ambiguous &&
        p.title
          .toLowerCase()
          .match(/[\p{L}\d]{4,}/gu)
          ?.some((w) => terms.has(w)),
    );
    add({
      file: article.file,
      title: 'Check discovery · ' + article.title,
      why:
        'No incoming static link found. ' +
        (related
          ? 'Check whether a link from ' + related.route + ' would help.'
          : 'Check navigation and generated links.'),
    });
    routes.delete(article.route);
  }
  for (const article of available.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))) {
    if (weeks.length === 4) break;
    if (routes.has(article.route) && article.date && article.date <= shift(start, -365))
      add({
        file: article.file,
        title: 'Verify accuracy · ' + article.title,
        why: 'Dated ' + article.date + '. Check versions and sources. Keep accurate copy.',
      });
  }
  return weeks;
}
