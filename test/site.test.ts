// The website in site/ is written by hand. Every docs page repeats the same list of pages, and
// every link is typed. These tests read the files and fail when a link leads nowhere, or when one
// page has fallen behind the others. Nothing is fetched.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const site = fileURLToPath(new URL('../site', import.meta.url));
const ORIGIN = 'https://www.gritship.com';
const REPO = 'https://github.com/imtiazrayhan/gritship';

/** Every page of the site, as a path inside site/: `index.html`, `docs/index.html`. */
function pagesIn(folder = ''): string[] {
  return fs
    .readdirSync(path.join(site, folder), { withFileTypes: true })
    .flatMap((entry) => {
      const inside = path.posix.join(folder, entry.name);
      if (entry.isDirectory()) return pagesIn(inside);
      return entry.name.endsWith('.html') ? [inside] : [];
    })
    .sort();
}

/** The address that a page is served at: `docs/index.html` is `/docs`. */
const addressOf = (page: string) => '/' + page.replace(/(^|\/)index\.html$/, '');

/** The file that an address of the site leads to, or null. `/docs` leads to `docs/index.html`. */
function fileAt(address: string): string | null {
  const inside = address.replace(/^\/+|\/+$/g, '');
  const candidates = inside ? [inside, `${inside}/index.html`] : ['index.html'];
  return (
    candidates.find((candidate) => {
      const full = path.join(site, candidate);
      return fs.existsSync(full) && fs.statSync(full).isFile();
    }) ?? null
  );
}

const read = (page: string) => fs.readFileSync(path.join(site, page), 'utf8');
const all = (text: string, pattern: RegExp) =>
  [...text.matchAll(pattern)].map((found) => found[1] ?? '');
const one = (text: string, pattern: RegExp) => text.match(pattern)?.[1] ?? null;

/** What a page links to or loads. A picture that is written into the page itself is no link. */
const linksOf = (html: string) =>
  all(html, /\s(?:href|src)="([^"]*)"/g).filter((link) => !link.startsWith('data:'));

/** The one address that the site writes to. */
const MAIL = 'mailto:hello@gritship.com';

/** A link that opens a mail leads to no page. */
const isMail = (link: string) => link.startsWith('mailto:');

/** The addresses that vercel.json sends on to another one, but for the rule that names a host. */
const moved = (
  JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as {
    redirects: { source: string; destination: string; has?: unknown }[];
  }
).redirects.filter((rule) => !rule.has);

const pages = pagesIn();
const docs = pages.filter((page) => page.startsWith('docs/'));

/** The styles of the site: the stylesheets that its pages load, and the styles inside a page. */
const styles = new Map<string, string>();
for (const page of pages) {
  const html = read(page);
  styles.set(page, all(html, /<style>([\s\S]*?)<\/style>/g).join('\n'));
  for (const sheet of all(html, /<link rel="stylesheet" href="([^"]*)">/g)) {
    const file = fileAt(sheet);
    if (file) styles.set(file, read(file));
  }
}

/** The files that styles load, such as a font. A picture that is written into the styles is none. */
const loadsOf = (css: string) =>
  all(css, /url\(\s*["']?([^"')]+)["']?\s*\)/g).filter((link) => !link.startsWith('data:'));

/** The font files of the site, as addresses: `/fonts/name.woff2`. */
const fonts = fs
  .readdirSync(path.join(site, 'fonts'))
  .filter((name) => name.endsWith('.woff2'))
  .map((name) => `/fonts/${name}`);

/** The gradients that the drawings of a page are painted with, by id: `fill="url(#metal)"`. */
const paintsOf = (html: string) => all(html, /\s(?:fill|stroke)="url\(#([^)"]+)\)"/g);

/** Top-level CSS rules, keyed by selector, with declarations merged in order. */
function cssRulesOf(css: string): Map<string, Map<string, string>> {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = new Map<string, Map<string, string>>();
  let depth = 0;
  let start = 0;
  let selector = '';
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (ch === '{') {
      if (depth === 0) {
        selector = clean.slice(start, i).trim();
        start = i + 1;
      }
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        if (selector && !selector.startsWith('@')) {
          const body = clean.slice(start, i);
          for (const raw of selector.split(',')) {
            const key = raw.trim().replace(/\s+/g, ' ');
            if (!key) continue;
            const decls = rules.get(key) ?? new Map<string, string>();
            for (const part of body.split(';')) {
              const colon = part.indexOf(':');
              if (colon === -1) continue;
              const prop = part.slice(0, colon).trim().toLowerCase();
              const value = part.slice(colon + 1).trim();
              if (prop) decls.set(prop, value);
            }
            rules.set(key, decls);
          }
        }
        start = i + 1;
      }
    }
  }
  return rules;
}

/** The list of pages on the left of a docs page. */
const listOf = (page: string) => one(read(page), /<nav class="side"[^>]*>([\s\S]*?)<\/nav>/) ?? '';

/** The addresses in the list, in the order shown. */
const listed = (page: string) => all(listOf(page), /href="([^"]*)"/g);

describe('the website', () => {
  it('has a landing page and docs', () => {
    expect(pages).toContain('index.html');
    expect(docs).toContain('docs/index.html');
    expect(docs.length).toBeGreaterThan(1);
  });

  it('has no link that leads nowhere', () => {
    const dead: string[] = [];
    for (const page of pages) {
      for (const link of linksOf(read(page))) {
        // Another website, or a mail. Neither is fetched here.
        if (link.startsWith('https://') || isMail(link)) continue;
        const [address = '', heading] = link.split('#');
        const target = address ? fileAt(address) : page;
        if (!target) dead.push(`${page}: ${link} is no page of the site`);
        else if (heading && !read(target).includes(` id="${heading}"`)) {
          dead.push(`${page}: ${link} names a heading that ${target} does not have`);
        }
      }
    }
    expect(dead).toEqual([]);
  });

  // A page is served at /docs and at /docs/ alike. A link that starts from the folder of its
  // page leads to two different places from those two addresses.
  it('starts every link at the root, at a heading of the same page, at https, or at a mail', () => {
    const loose = pages.flatMap((page) =>
      linksOf(read(page))
        .filter((link) => !/^(?:\/|#|https:\/\/|mailto:)/.test(link))
        .map((link) => `${page}: ${link}`),
    );
    expect(loose).toEqual([]);
  });

  it('links to the project and explains how to run it from source without an invitation', () => {
    const home = read('index.html');
    const download = read('docs/download/index.html');
    expect(linksOf(home)).toContain(REPO);
    expect(linksOf(home)).toContain('/docs/download#source');
    expect(linksOf(read('docs/index.html'))).toContain('/docs/download#source');
    expect(linksOf(read('invite/index.html'))).toContain('/docs/download#source');
    expect(linksOf(download)).toContain(REPO);
    expect(download).toContain(`git clone ${REPO}.git`);
    expect(download).toContain('npm ci');
    expect(download).toContain('npm run dev');
    expect(download).toContain('npm run dist');
    for (const page of pages) {
      expect(read(page), page).not.toMatch(/by invitation only/i);
    }
  });

  it('leads from every page to the latest Mac release and keeps mail on one address', () => {
    for (const page of pages) {
      const html = read(page);
      expect(linksOf(html), page).toContain(`${REPO}/releases/latest`);
      expect(linksOf(html), page).not.toContain('/invite');
      for (const link of linksOf(html).filter((url) => url.includes('github.com/imtiazrayhan'))) {
        expect(
          [REPO, `${REPO}/releases/latest`, `${REPO}/blob/main/CONTRIBUTING.md`],
          page,
        ).toContain(link);
      }
      for (const mail of linksOf(html).filter(isMail)) expect(mail.split('?')[0], page).toBe(MAIL);
    }
  });

  // A page that was removed may still be linked to from elsewhere.
  it('sends the address of a removed page on to a page that is there', () => {
    expect(moved.map((rule) => rule.source)).toContain('/docs/run-from-source');
    for (const { source, destination } of moved) {
      expect(fileAt(source), source).toBeNull();
      expect(fileAt(destination), destination).not.toBeNull();
    }
  });

  it('gives every page its own address, title and description', () => {
    for (const page of pages) {
      const html = read(page);
      expect(one(html, /<link rel="canonical" href="([^"]*)">/), page).toBe(
        ORIGIN + addressOf(page),
      );
      expect(one(html, /<title>([^<]+)<\/title>/), page).toBeTruthy();
      expect(one(html, /<meta name="description" content="([^"]+)">/), page).toBeTruthy();
    }
    for (const what of [/<title>([^<]+)<\/title>/, /<meta name="description" content="([^"]+)">/]) {
      const said = pages.map((page) => one(read(page), what));
      expect(new Set(said).size, String(what)).toBe(pages.length);
    }
  });

  // A font that is not there does not fail a page: the browser draws another one in its place,
  // and nobody sees an error.
  it('has every file that its styles load, and names each from the root', () => {
    const missing: string[] = [];
    for (const [file, css] of styles) {
      for (const link of loadsOf(css)) {
        if (!link.startsWith('/') || !fileAt(link)) missing.push(`${file}: ${link}`);
      }
    }
    expect(missing).toEqual([]);
  });

  // The license of a font asks that its text goes with the files.
  it('uses every font file that it holds, and keeps the license next to the fonts', () => {
    const loaded = new Set([...styles.values()].flatMap(loadsOf));
    expect(fonts.filter((font) => !loaded.has(font))).toEqual([]);
    expect(read('fonts/OFL.txt')).toContain('SIL OPEN FONT LICENSE Version 1.1');
  });

  // A drawing that names a gradient which its page does not hold is not drawn at all, and the
  // browser reports nothing. The icons of a page share one gradient at the top of that page.
  it('holds in each page the gradients that its drawings are painted with', () => {
    const missing = pages.flatMap((page) => {
      const html = read(page);
      return [...new Set(paintsOf(html))]
        .filter((id) => !html.includes(` id="${id}"`))
        .map((id) => `${page}: ${id}`);
    });
    expect(missing).toEqual([]);
  });

  // A stretched-link card puts a positioned h3 a::before overlay over the whole card. Any inline
  // link in a paragraph inside that card must be positioned above it so clicks reach the link.
  it('elevates inline links inside stretched-link cards above the card overlay', () => {
    const rules = cssRulesOf(styles.get('index.html') ?? '');
    const stretched: string[] = [];
    for (const [selector, decls] of rules) {
      const group = selector.match(/^\.([\w-]+)\s+h3\s+a::before$/)?.[1];
      if (group && decls.get('position') === 'absolute' && decls.get('inset') === '0') {
        stretched.push(group);
      }
    }
    expect(stretched.toSorted()).toEqual(['feats', 'flow']);
    for (const group of stretched) {
      const overlay = rules.get(`.${group} h3 a::before`);
      const inline = rules.get(`.${group} p a`);
      const parsedOverlayZ = Number(overlay?.get('z-index') ?? '0');
      const overlayZ = Number.isNaN(parsedOverlayZ) ? 0 : parsedOverlayZ;
      const inlineZ = Number(inline?.get('z-index') ?? '0');
      expect(inline?.get('position'), `.${group} p a position`).toBe('relative');
      expect(inlineZ, `.${group} p a z-index`).toBeGreaterThan(overlayZ);
    }
  });
});

describe('the docs', () => {
  it('show the same list of pages on every page', () => {
    const unmarked = (page: string) => listOf(page).replace(' aria-current="page"', '');
    const first = unmarked('docs/index.html');
    expect(first).not.toBe('');
    for (const page of docs) expect(unmarked(page), page).toBe(first);
  });

  it('list every docs page once, and no other page', () => {
    expect(listed('docs/index.html').toSorted()).toEqual(docs.map(addressOf).toSorted());
  });

  it('mark in the list the page that is open, and only that one', () => {
    for (const page of docs) {
      expect(all(listOf(page), /href="([^"]*)" aria-current="page"/g), page).toEqual([
        addressOf(page),
      ]);
      expect(listOf(page).match(/aria-current/g), page).toHaveLength(1);
    }
  });

  it('lead to the page before and the page after in the order of the list', () => {
    const order = listed('docs/index.html');
    for (const page of docs) {
      const html = read(page);
      const at = order.indexOf(addressOf(page));
      expect(one(html, /<a class="prev" href="([^"]*)"/), page).toBe(order[at - 1] ?? null);
      expect(one(html, /<a class="next" href="([^"]*)"/), page).toBe(order[at + 1] ?? null);
    }
  });
});
