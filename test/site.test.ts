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

const redirects = (
  JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as {
    redirects: { source: string; destination: string; has?: unknown; permanent: boolean }[];
  }
).redirects;

/** The addresses that vercel.json sends on to another one, but for the rule that names a host. */
const moved = redirects.filter((rule) => !rule.has);

const pages = pagesIn();
const docs = pages.filter((page) => page.startsWith('docs/'));

// Read the map data as text so this Node test doesn't import the browser's canvas renderer.
const crew = all(read('../src/renderer/src/network.ts'), /\['(\w+)',\s*[\d.]+,\s*[\d.]+\]/g);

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

  it('loads TrimStats once on every page with first-party analytics enabled', () => {
    const settings = [
      'defer',
      'data-site="pk_live_259694df3fb6a6824f6651ee"',
      'data-mode="first-party"',
      'data-friction="true"',
      'data-vitals="true"',
      'data-errors="true"',
    ];
    for (const page of pages) {
      const scripts = all(read(page), /<script\b([^>]*)>/g)
        .map((tag) => tag.trim().split(/\s+/))
        .filter((attrs) => attrs.includes('src="https://collect.trimstats.com/t.js"'));
      expect(scripts, page).toHaveLength(1);
      for (const setting of settings) expect(scripts[0], page).toContain(setting);
    }
  });

  it('uses the Harbor palette and browser theme on every page', () => {
    const app = read('../src/renderer/src/app.css');
    const palette = styles.get('harbor.css') ?? '';
    for (const color of ['bg', 'ink', 'accent', ...crew]) {
      const property = new RegExp(`--${color}: (#[a-f0-9]+);`);
      expect(one(palette, property), color).toBe(one(app, property));
    }
    for (const page of pages) {
      const html = read(page);
      expect(linksOf(html), page).toContain('/harbor.css');
      expect(all(html, /<meta name="theme-color" content="([^"]+)"/g), page).toEqual([
        one(palette, /--bg: (#[a-f0-9]+);/),
      ]);
    }
  });

  it('gives every member of the Harbor map a named link to its guide', () => {
    const home = read('index.html');
    const map = one(home, /<nav[^>]*id="agents"[^>]*>([\s\S]*?)<\/nav>/) ?? '';
    const guides = all(map, /<a [^>]*href="\/docs[^"]*"[^>]*>([\s\S]*?)<\/a>/g);
    expect(crew).toContain('helm');
    expect(guides).toHaveLength(crew.length);
    for (const name of crew) {
      expect(
        guides.filter((guide) => guide.toLowerCase().includes(`>${name}<`)),
        name,
      ).toHaveLength(1);
    }
  });

  it('offers a pause control and only starts the map for visitors who allow motion', () => {
    const home = read('index.html');
    const css = styles.get('home.css') ?? '';
    expect(home).toContain('type="checkbox" role="switch" aria-label="Animate Harbor map"');
    expect(css).toContain('animation-play-state: paused');
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: no-preference\)\s*\{[^@]*:checked[^@]*animation-play-state: running/,
    );
  });

  it('lets visitors explore the Studio example without submitting anything', () => {
    const home = read('index.html');
    const studio = one(home, /<div class="studio"([\s\S]*?)<\/section>/) ?? '';
    for (const name of ['queue', 'view', 'compare']) {
      const choices = all(studio, new RegExp(`<input type="radio" name="${name}" ([^>]+)>`, 'g'));
      expect(choices.length, name).toBeGreaterThan(1);
      expect(
        choices.filter((choice) => choice.includes('checked')),
        name,
      ).toHaveLength(1);
      for (const choice of choices) {
        const panel = one(choice, /aria-controls="([^"]+)"/);
        expect(panel, choice).toBeTruthy();
        expect(studio).toContain(` id="${panel}"`);
      }
    }
    expect(studio).not.toContain('<form');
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

  it('makes every redirect permanent', () => {
    for (const { source, permanent } of redirects) expect(permanent, source).toBe(true);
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

  it('points robots.txt at the sitemap and lists every indexable page in sitemap.xml', () => {
    const robots = read('robots.txt');
    const lines = robots.split(/\r?\n/).map((line) => line.trim());
    expect(lines).toContain('User-agent: *');
    expect(lines).toContain('Allow: /');
    expect(lines).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);

    const sitemap = read('sitemap.xml');
    const urls = all(sitemap, /<loc>([^<]+)<\/loc>/g);
    const noindex = /<meta name="robots" content="[^"]*\bnoindex\b[^"]*">/i;
    const indexable = pages
      .filter((page) => !noindex.test(read(page)))
      .map((page) => ORIGIN + addressOf(page));

    expect(sitemap).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls.toSorted()).toEqual(indexable.toSorted());
    expect(urls).not.toContain(`${ORIGIN}/invite/sent`);
  });
});

describe('the docs', () => {
  it('keeps wide tables inside named scroll regions that accept keyboard focus', () => {
    for (const page of docs) {
      const html = read(page);
      const regions = html.match(
        /<div class="scroll" tabindex="0" role="region" aria-label="[^"]+">\s*<table\b/g,
      );
      expect(regions?.length ?? 0, page).toBe(html.match(/<table\b/g)?.length ?? 0);
    }
  });

  it('explains updates and the older-version exception on the overview', () => {
    const overview = read('docs/index.html');
    const built = one(overview, /<ul class="built">([\s\S]*?)<\/ul>/) ?? '';
    expect(built).toContain('GritShip does not run on an Intel Mac.');
    expect(built).toContain('Starting with 0.7.0, GritShip checks for updates in the background.');
    expect(built).toContain('Check for Updates…');
    expect(built).toContain('You choose when to install, and can wait for running work to finish.');
    expect(built).toContain('Versions before 0.7.0 need a');
    expect(built).toContain('<a href="/docs/download#update">one-time manual update</a>');
    expect(built).not.toContain('an update by itself');
    expect(built).not.toContain('download the new version');
  });

  it('names every service in each summary on the Services page', () => {
    const html = read('docs/services/index.html');
    const summaries = {
      description: one(html, /<meta name="description" content="([^"]+)">/),
      sharing: one(html, /<meta property="og:description" content="([^"]+)">/),
      opening: one(html, /<p class="lede">(.*?)<\/p>/s),
      agents: one(html, /<h2 id="who">.*?<ul>(.*?)<\/ul>/s),
    };
    const services = [
      'PostHog',
      'Stripe',
      'Sentry',
      'Google Search Console (Pulse)',
      'GitHub',
      'Gmail',
      'browser checks',
      'page speed',
    ];
    for (const [name, summary] of Object.entries(summaries)) {
      for (const service of services) expect(summary, name).toContain(service);
    }
  });

  it('keeps the agent summary consistent with the service details', () => {
    const html = read('docs/services/index.html');
    const section = (id: string) =>
      one(html, new RegExp(`<h[23] id="${id}">(.*?)<h[23] `, 's')) ?? '';
    const entries = all(section('who'), /<li>(.*?)<\/li>/gs).map((item) =>
      item.replace(/<[^>]+>/g, ''),
    );
    const agent = (name: string) => entries.find((item) => item.startsWith(name + ' '));

    expect(section('outcomes')).toMatch(/aggregate figures and goals.*through Radar/);
    expect(agent('Radar')).toMatch(/product outcome findings.*PostHog, Stripe and Sentry/);
    expect(section('experiments')).toMatch(/Radar receives.*flag keys and decisions/);
    expect(agent('Radar')).toContain('up to three previous flag keys and decisions');
    expect(section('browser')).toContain('observations can guide Radar');
    expect(agent('Radar')).toContain('observations from browser checks');
    expect(agent('Radar')).toContain('no Google Search Console data');

    const opportunities = section('opportunities');
    expect(opportunities).toContain('Turning off opportunities stops sharing with both agents');
    expect(opportunities).toContain('does not give the AI the search term or key file');
    expect(agent('Beacon')).toContain('leaves out the search term and key file');
    for (const text of [opportunities, agent('Beacon')]) {
      expect(text).toMatch(/URL, a task key.*numbers for the page and one unnamed query/);
    }
    for (const text of [opportunities, agent('Signal')]) {
      expect(text).toMatch(/can receive the public URL alone.*a growing page/);
    }
    expect(section('pulse')).toContain('scheduled Helm round');
    expect(section('outcomes')).toContain('Helm uses the observations to break ties');
    expect(agent('Helm')).toContain('uses product outcomes and search priority to rank work');
    expect(section('who')).not.toContain('Helm, Forge, Beacon and Signal get none of it');
  });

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
