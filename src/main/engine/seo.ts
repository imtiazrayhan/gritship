// What Beacon gets of the live site before a run: the faults that anybody can see from outside,
// found without an AI. Beacon reads the repo and cannot see what the server makes of it. GritShip
// asks for the robots file, the live page, the sitemap and a few of the pages that it names, and
// for nothing more. It counts nothing and gives no marks: each line names an address and what
// stood there. What a site can do on purpose, or what GritShip cannot tell for sure, is left out.
//
// The words around the facts are the ones of this file. Of the site there are only its addresses
// and the rules of its robots file in them, both cut short. No word of a page is among them, so a
// task of Beacon can still be `auto`.
import http from 'node:http';
import https from 'node:https';
import type { Unanswered } from '../../shared/board';
import { look, type Found, type Kind, type Look } from './board';
import { lookup, innerName } from './outer';
import { pieces, uncoded } from './html';
import { hostsOf } from './profile';
import { livePage } from './release';

/** The bytes of one answer that are read. No page that a person reads has more. */
const BYTES = 2 * 1024 * 1024;
/** How long one answer may take, and all of them together, in milliseconds. */
const WAIT = 10_000;
const ALL = 40_000;
/** How often an address may send GritShip on to another one of the site. */
const STEPS = 5;
/** The pages of the sitemap that are asked for. */
const PAGES = 4;
/** The lines that Beacon gets at most. */
const LINES = 12;
/** The letters of an address and of a rule in a line. */
const LETTERS = 160;
const RULE = 80;

/** What a server answered. */
export interface Answer {
  status: number;
  /** The names are in lower case. */
  headers: Readonly<Record<string, string>>;
  /** Empty when nothing was asked for, or when it came in a form that GritShip does not read. */
  body: string;
  /** False when there was more than what `body` holds. */
  whole: boolean;
}

/** Asks for one address and follows it nowhere. Throws when there is no answer. */
export type Get = (url: URL, method: 'GET' | 'HEAD', signal: AbortSignal) => Promise<Answer>;

export const read: Get = (url, method, signal) => requestPage(url, method, signal, false);

// Untrusted publisher names must resolve to public addresses at connection time.
export const readPublisher: Get = (url, method, signal) => {
  if (
    url.protocol !== 'https:' ||
    !/^[a-z0-9.-]+\.[a-z]+$/.test(url.hostname) ||
    innerName(url.hostname) ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash
  )
    return Promise.reject(new Error('Invalid publisher URL'));
  return requestPage(url, method, signal, true);
};

const requestPage = (
  url: URL,
  method: 'GET' | 'HEAD',
  signal: AbortSignal,
  publicOnly: boolean,
): Promise<Answer> =>
  new Promise((resolve, reject) => {
    const request = (url.protocol === 'https:' ? https : http).request(url, {
      method,
      // Nothing is unpacked here, so nothing packed is asked for.
      headers: { accept: '*/*', 'accept-encoding': 'identity', 'user-agent': 'node' },
      // Nothing is kept open for a next page.
      agent: false,
      ...(publicOnly ? { lookup } : {}),
      signal,
    });
    request.on('error', reject);
    request.on('response', (response) => {
      const headers = Object.fromEntries(
        Object.entries(response.headers).map(([name, value]) => [name, [value].flat().join(', ')]),
      );
      const parts: Buffer[] = [];
      let size = 0;
      const end = (whole: boolean) => {
        const body = Buffer.concat(parts).subarray(0, BYTES).toString('utf8');
        resolve({ status: response.statusCode ?? 0, headers, body, whole });
      };
      response.on('error', reject);
      if (
        response.statusCode !== 200 ||
        (headers['content-encoding'] ?? 'identity') !== 'identity'
      ) {
        end(false);
        response.destroy();
        return;
      }
      response.on('data', (part: Buffer) => {
        parts.push(part);
        size += part.length;
        if (size <= BYTES) return;
        end(false);
        response.destroy();
      });
      response.on('end', () => end(true));
    });
    request.end();
  });

/** One thing that GritShip found: an address, and what stood there. */
interface Fact {
  at: string;
  what: string;
}

/** The names of fields in an address that hold something that nobody else may have. */
const SECRET = /(?:token|secret|api[_-]?key|jwt|password)$/i;

/** The fields of an address that hold what looks like a secret. `?token=btc` is only a word. */
const secretsOf = (url: URL) =>
  [...url.searchParams].flatMap(([name, value]) =>
    SECRET.test(name) && value.length >= 16 && /\d/.test(value) ? [name] : [],
  );

/** Words of the site as a line shows them: on one line, short, and without what hides. */
const cut = (words: string, max: number) => {
  const plain = words.replace(/[\p{C}\s]+/gu, ' ').trim();
  return plain.length > max ? `${plain.slice(0, max)}…` : plain;
};

/** An address as a line shows it. */
function shown(url: URL): string {
  const safe = new URL(url);
  for (const name of secretsOf(url)) safe.searchParams.set(name, 'HIDDEN');
  return cut(safe.href, LETTERS);
}

/** True for a host that only a machine on somebody's own network has. */
const local = ({ hostname }: URL) =>
  /^(?:127|10|0|169\.254|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.[\d.]+$/.test(hostname) ||
  /(?:^|\.)(?:localhost|local|internal)$/.test(hostname) ||
  hostname.startsWith('[') ||
  !hostname.includes('.');

/** An address that stands on a page or in a file, or null for what is none. */
function addressOf(words: string | undefined, base?: URL): URL | null {
  try {
    const url = new URL((words ?? '').trim(), base);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

/** Where an answer sends the visitor on to, or null when it sends nobody on. */
const onward = ({ status, headers }: Answer, from: URL) =>
  [301, 302, 303, 307, 308].includes(status) ? addressOf(headers['location'], from) : null;

const isHtml = ({ body, headers }: Answer) =>
  /^\s*<(?:!doctype html|html)\b/i.test(body) || /\bhtml\b/i.test(headers['content-type'] ?? '');

// --- The robots file, as RFC 9309 has it.

/**
 * The crawlers that a page needs to be found: the ones that build the index of a search engine, or
 * of the search in an AI product. Read on 26 December 2026 in what each company says of its own:
 * https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers,
 * https://developers.openai.com/api/docs/bots, https://docs.perplexity.ai/docs/resources/perplexity-crawlers,
 * https://support.claude.com/en/articles/8896518 and https://www.bing.com/webmasters/help.
 *
 * Crawlers that only collect texts to train a model, such as GPTBot, ClaudeBot and Google-Extended,
 * are not here. To keep them out is a choice, and it takes no page out of a search.
 */
const SEARCH = ['Googlebot', 'bingbot', 'OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot'];

interface Rule {
  allow: boolean;
  path: string;
  /** The crawlers that the group is for, as the file names it. */
  agent: string;
  /** True for a rule that Cloudflare put in front of the file. */
  managed: boolean;
}

export interface Robots {
  /** The rules of each crawler in SEARCH, by its name in lower case. `*` has those of all others. */
  groups: Map<string, Rule[]>;
  /** What stands behind each "Sitemap:". */
  sitemaps: string[];
}

/** The names in a robots file that are asked about. */
const ASKED: ReadonlySet<string> = new Set(['*', ...SEARCH.map((name) => name.toLowerCase())]);

/**
 * Reads a robots file. What is no rule in it is passed over, as each crawler does. Each rule is
 * kept once for each crawler that it is for. So only the names that are asked about count, and
 * each of them once: a long file of names and rules would else fill the memory.
 */
export function robotsOf(text: string): Robots {
  const groups = new Map<string, Rule[]>();
  const sitemaps: string[] = [];
  let agents = new Map<string, string>();
  let begun = false;
  let managed = false;
  for (const row of text.replace(/^\ufeff/, '').split(/\r\n?|\n/)) {
    if (/^\s*# (?:BEGIN|END) Cloudflare Managed content/i.test(row)) {
      managed = /BEGIN/i.test(row);
      continue;
    }
    const plain = row.split('#', 1)[0] ?? '';
    const colon = plain.indexOf(':');
    if (colon < 0) continue;
    const key = plain.slice(0, colon).trim().toLowerCase();
    const value = plain.slice(colon + 1).trim();
    if (key === 'user-agent') {
      // Names that follow each other share the rules after them. A name after a rule begins anew.
      if (begun) agents = new Map();
      begun = false;
      const agent = value === '*' ? '*' : (/^[a-z_-]+/i.exec(value)?.[0] ?? '');
      const name = agent.toLowerCase();
      if (!ASKED.has(name)) continue;
      agents.set(name, agent);
      if (!groups.has(name)) groups.set(name, []);
    } else if (key === 'allow' || key === 'disallow') {
      begun = true;
      // An empty one forbids nothing.
      if (!value) continue;
      for (const [name, agent] of agents) {
        groups.get(name)?.push({ allow: key === 'allow', path: value, agent, managed });
      }
    } else if (key === 'sitemap' && value) sitemaps.push(value);
  }
  return { groups, sitemaps };
}

/** Paths can be written with codes or without. This writes the letters that need one as codes. */
const coded = (path: string) =>
  path
    .replace(/\p{Cs}/gu, '\ufffd')
    .replace(/[^\0-\x7f]+/g, encodeURIComponent)
    .replace(/%[\da-f]{2}/gi, (code) => code.toUpperCase());

/** True when a path begins as a rule says. `*` stands for any letters, and `$` for the end. */
function fits(rule: string, path: string): boolean {
  const ends = rule.endsWith('$');
  const [first = '', ...rest] = coded(ends ? rule.slice(0, -1) : rule).split('*');
  const whole = coded(path);
  if (!whole.startsWith(first)) return false;
  let from = first.length;
  const last = ends ? rest.pop() : undefined;
  for (const part of rest) {
    const at = whole.indexOf(part, from);
    if (at < 0) return false;
    from = at + part.length;
  }
  if (!ends) return true;
  return last === undefined
    ? from === whole.length
    : whole.length - last.length >= from && whole.endsWith(last);
}

/** The rule that keeps a crawler from a path, or null when it may read it. The longest one counts. */
export function barred({ groups }: Robots, crawler: string, path: string): Rule | null {
  const rules = groups.get(crawler.toLowerCase()) ?? groups.get('*') ?? [];
  let best: Rule | null = null;
  for (const rule of rules) {
    if (!fits(rule.path, path)) continue;
    const more = rule.path.length - (best?.path.length ?? -1);
    if (more > 0 || (more === 0 && rule.allow)) best = rule;
  }
  return best?.allow ? null : best;
}

const listed = (names: readonly string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '');

/** The crawlers of a search that the robots file keeps from the live page. */
function kept(robots: Robots, file: URL, page: URL): Fact[] {
  const path = page.pathname + page.search;
  const by = new Map<Rule, string[]>();
  for (const crawler of SEARCH) {
    const rule = barred(robots, crawler, path);
    if (rule) by.set(rule, [...(by.get(rule) ?? []), crawler]);
  }
  return [...by].map(([rule, crawlers]) => {
    const swapped =
      crawlers.includes('OAI-SearchBot') &&
      !barred(robots, 'GPTBot', path) &&
      '. It lets GPTBot in, which only reads to train models. OAI-SearchBot is the one for the search in ChatGPT';
    const elsewhere =
      rule.managed &&
      '. Cloudflare writes this part of the file, so it is changed in the account at Cloudflare and not in the repository';
    return {
      at: shown(file),
      what: `it keeps ${listed(crawlers)} from ${shown(page)}, with "Disallow: ${cut(rule.path, RULE)}" for "User-agent: ${rule.agent}"${swapped || ''}${elsewhere || ''}`,
    };
  });
}

// --- One page.

/** What GritShip reads of the source of a page. */
interface Page {
  /** The rules for search engines that stand on the page, each as its tag has it. */
  robots: string[];
  canonical: string | null;
  image: string | null;
  /** The base that addresses on the page go from, when it names one. */
  base: string | null;
  /** Each block of structured data. */
  data: string[];
  /** The words that a visitor without scripts gets. */
  words: number;
  scripts: number;
  /** The id of the element that a script fills, or null. */
  mount: string | null;
  password: boolean;
}

/** The names that frameworks give the element that their script fills. */
const MOUNTS = ['root', '__next', '__nuxt', 'app'];

function pageOf(html: string): Page {
  const page: Page = {
    ...{ robots: [], canonical: null, image: null, base: null, data: [] },
    ...{ words: 0, scripts: 0, mount: null, password: false },
  };
  let data = false;
  // A browser that runs scripts passes over what stands in `noscript`.
  let hidden = 0;
  for (const piece of pieces(html)) {
    if (piece.kind === 'words') {
      if (data && piece.of === 'script') page.data.push(piece.words);
      if (!piece.of && !hidden) page.words += piece.words.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
      continue;
    }
    if (piece.name === 'noscript') hidden = piece.kind === 'open' ? 1 : 0;
    if (piece.kind === 'close' || hidden) continue;
    const { name, at } = piece;
    const [id = '', type = '', content = ''] = [at['id'], at['type'], at['content']];
    const called = (at['name'] ?? at['property'] ?? '').toLowerCase();
    if (name === 'script') {
      page.scripts++;
      data = type.toLowerCase().startsWith('application/ld+json');
    }
    if (name === 'meta' && /^(?:robots|googlebot|bingbot)$/.test(called)) {
      if (/\b(?:noindex|none)\b/i.test(content)) page.robots.push(`<meta name="${called}">`);
    }
    if (name === 'meta' && called === 'og:image') page.image ??= content;
    if (name === 'link' && /(?:^|\s)canonical(?:\s|$)/i.test(at['rel'] ?? '')) {
      page.canonical ??= at['href'] ?? null;
    }
    if (name === 'base') page.base ??= at['href'] ?? null;
    if (name === 'input' && type.toLowerCase() === 'password') page.password = true;
    if (MOUNTS.includes(id)) page.mount ??= id;
  }
  return page;
}

/** True when the header X-Robots-Tag keeps the page out of each search, or out of Google or Bing. */
function unlisted(header = ''): boolean {
  // A name in front holds for all that follows it.
  let crawler = '*';
  return header.split(',').some((one) => {
    const [, name, rest = one] = /^\s*([\w-]+)\s*:(.*)$/.exec(one) ?? [];
    if (name && !/^(?:unavailable_after|max-.*)$/i.test(name)) crawler = name.toLowerCase();
    return (
      ['*', 'googlebot', 'bingbot'].includes(crawler) && /^\s*(?:noindex|none)\s*$/i.test(rest)
    );
  });
}

/** What is wrong with one page that is meant to be found. `home` is the live page of the site. */
function faults(url: URL, answer: Answer, page: Page, own: (url: URL) => boolean, home: URL) {
  const said: string[] = [];
  const header = unlisted(answer.headers['x-robots-tag']) ? ['the header X-Robots-Tag'] : [];
  const keeps = [...header, ...new Set(page.robots)];
  if (keeps.length)
    said.push(`it tells search engines not to list it, with "noindex" in ${listed(keeps)}`);

  const base = addressOf(page.base ?? undefined, url) ?? url;
  const canonical = page.canonical === null ? null : addressOf(page.canonical, base);
  if (canonical) {
    const names = `it names ${shown(canonical)} as its canonical address`;
    if (local(canonical)) said.push(`${names}, which is a machine of a developer`);
    else if (!own(canonical)) said.push(`${names}, which is on another host`);
    else if (url.pathname !== home.pathname && canonical.pathname === '/' && !canonical.search) {
      said.push(`${names}, which is the first page of the site and not this one`);
    }
  }

  const image = page.image?.trim();
  const picture = addressOf(image);
  // Shown as an address: it can be any words, and no word of a page goes to Beacon.
  const path = addressOf(image, home);
  if (image && !picture && path && !/^(?:\/\/|[a-z][a-z\d+.-]*:)/i.test(image)) {
    said.push(
      `its og:image is "${cut(path.pathname + path.search, RULE)}", without the host. Whoever shows a link to the page needs the whole address`,
    );
  } else if (picture && local(picture)) {
    said.push(`its og:image is ${shown(picture)}, which is a machine of a developer`);
  }

  // A page that was cut off can end in the middle of such a block.
  page.data.forEach((block, n) => {
    const text = block.trim();
    // Some systems wrap the data for old browsers. Who reads it can take that off.
    if (!text || !answer.whole || /<!--|CDATA/.test(text)) return;
    try {
      JSON.parse(text);
    } catch (error) {
      const line = /line (\d+)/.exec(error instanceof Error ? error.message : '')?.[1];
      said.push(
        `block ${n + 1} of its structured data (application/ld+json) is no valid JSON${line ? `: line ${line} of the block` : ''}`,
      );
    }
  });

  if (page.mount && page.scripts && page.words <= 3 && answer.whole) {
    said.push(
      `the server sends it without its text, which a script in the browser puts into the element with the id "${page.mount}"`,
    );
  }
  return said;
}

// --- The sitemap.

interface Entry {
  url: URL;
  changed: string;
}

/** What a sitemap names. Null for what is no sitemap in XML. */
export function sitemapOf(xml: string): { index: boolean; count: number; entries: Entry[] } | null {
  let index: boolean | null = null;
  let count = 0;
  let inside: 'loc' | 'lastmod' | null = null;
  let one = { loc: '', lastmod: '' };
  const entries: Entry[] = [];
  for (const piece of pieces(xml)) {
    if (piece.kind === 'words') {
      if (inside) one[inside] += piece.words;
      continue;
    }
    const { name } = piece;
    if (index === null) {
      if (name !== 'urlset' && name !== 'sitemapindex') return null;
      index = name === 'sitemapindex';
    } else if (name === 'loc' || name === 'lastmod') inside = piece.kind === 'open' ? name : null;
    else if (name === 'url' || name === 'sitemap') {
      if (piece.kind === 'open') {
        count++;
        one = { loc: '', lastmod: '' };
        continue;
      }
      const url = addressOf(uncoded(one.loc));
      if (url) entries.push({ url, changed: one.lastmod.trim() });
    }
  }
  return index === null ? null : { index, count, entries };
}

/** Some of a list, from its start to its end. */
const some = <T>(all: readonly T[], most: number): T[] =>
  all.length <= most
    ? [...all]
    : Array.from({ length: most }, (_, n) => all[Math.round((n * (all.length - 1)) / (most - 1))]!);

/** What stands wrong in the list of a sitemap itself. */
function amiss(file: URL, count: number, entries: readonly Entry[], own: (url: URL) => boolean) {
  const facts: Fact[] = [];
  const say = (what: string) => facts.push({ at: shown(file), what });
  const many = (list: readonly Entry[]) =>
    list.length === 1 ? 'one address' : `${list.length} addresses`;
  if (!count) say('it is a sitemap that names no page');

  const near = entries.filter(({ url }) => local(url));
  const [first] = near;
  if (first) say(`it names ${many(near)} on a machine of a developer, such as ${shown(first.url)}`);
  // A sitemap may name a part of the site at another name. When all of it is elsewhere, no page
  // of this site is in it.
  else if (entries[0] && !entries.some(({ url }) => own(url))) {
    say(`all that it names is on another host, such as ${shown(entries[0].url)}`);
  }

  const open = entries.filter(({ url }) => secretsOf(url).length);
  if (open[0]) {
    say(
      `it names ${many(open)} with what looks like a secret in it, such as ${shown(open[0].url)}`,
    );
  }

  // A date alone can be the day on which the site went online. A time that all pages share to
  // the minute is the one at which the file was made.
  const times = entries.map(({ changed }) => (changed.includes('T') ? Date.parse(changed) : NaN));
  const [least, most] = [Math.min(...times), Math.max(...times)];
  if (entries.length >= 5 && !times.some(Number.isNaN) && most - least < 60_000) {
    say(
      `each of its ${entries.length} addresses has the same lastmod, ${new Date(least).toISOString()}, which is not when each page changed`,
    );
  }
  return facts;
}

/** Words in the path of a page on which a visitor signs in. */
const LOGIN = /\/(?:log|sign)[-_]?in\b|\/(?:auth|sso)\b/i;

/** Asks the site and says what is wrong with it. Throws when the live page does not answer. */
async function inspect(start: URL, get: Get): Promise<Fact[] | Unanswered> {
  const hosts = hostsOf(start.href);
  // Only these two names are ever asked, whatever the site says.
  const own = (url: URL) =>
    hosts.includes(url.hostname) && url.port === start.port && !url.username && !url.password;
  const all = AbortSignal.timeout(ALL);
  const ask = (url: URL, method: 'GET' | 'HEAD' = 'GET') =>
    get(url, method, AbortSignal.any([all, AbortSignal.timeout(WAIT)]));
  /** Goes where the site sends a visitor. Null when that is another site, or goes on for ever. */
  const visit = async (from: URL) => {
    let url = from;
    for (let step = 0; step <= STEPS; step++) {
      const answer = await ask(url);
      const next = onward(answer, url);
      if (!next) return { url, answer };
      if (!own(next)) return null;
      url = next;
    }
    return null;
  };
  /** The same for what only some sites have: no answer says nothing. */
  const maybe = (url: URL) => visit(url).catch(() => null);

  const came = await visit(start);
  if (!came || (LOGIN.test(came.url.pathname) && !LOGIN.test(start.pathname))) return 'refused';
  const { url: home, answer } = came;
  const gone = (status: number) => status === 404 || status === 410;
  // A server that is down for a moment, or that wants to see a person first, says nothing of the site.
  if (answer.status !== 200 && !gone(answer.status)) return 'refused';
  if (answer.status === 200 && (!isHtml(answer) || !answer.body)) return 'unreadable';
  const front = pageOf(answer.body);
  // A form to sign in and hardly a word beside it: nobody is to find such a page.
  if (front.password && front.words < 100) return 'refused';

  const facts: Fact[] = gone(answer.status)
    ? [{ at: shown(home), what: `the live page answers with the status ${answer.status}` }]
    : [];
  /** The pages that have the same fault, which is most often one fault in what makes them all. */
  const shared = new Map<string, URL[]>();
  const note = (url: URL, answer: Answer, page: Page) => {
    for (const what of faults(url, answer, page, own, home)) {
      shared.set(what, [...(shared.get(what) ?? []), url]);
    }
  };
  if (answer.status === 200) note(home, answer, front);

  // The robots file. One that is a page is what a site gives for each address that it does not have.
  const file = new URL('/robots.txt', home);
  const filed = await maybe(file);
  const robots =
    filed?.answer.status === 200 && filed.answer.body && !isHtml(filed.answer)
      ? robotsOf(filed.answer.body)
      : null;
  if (robots) facts.push(...kept(robots, file, home));

  // The sitemap that the robots file names, and otherwise the one at the usual place.
  let map = new URL('/sitemap.xml', home);
  let named = false;
  const [line] = robots?.sitemaps ?? [];
  if (line) {
    const at = addressOf(line);
    if (!at || local(at)) {
      const why = at ? 'which is on a machine of a developer' : 'which is no whole address';
      facts.push({ at: shown(file), what: `it names the sitemap "${cut(line, RULE)}", ${why}` });
    } else [map, named] = [at, true];
  }
  const answered = own(map) ? await maybe(map) : null;
  let site = answered?.answer.status === 200 ? sitemapOf(answered.answer.body) : null;
  if (named && answered && gone(answered.answer.status)) {
    facts.push({
      at: shown(map),
      what: `robots.txt names it as the sitemap, and it answers with the status ${answered.answer.status}`,
    });
  } else if (named && answered?.answer.status === 200 && !site && isHtml(answered.answer)) {
    facts.push({
      at: shown(map),
      what: 'robots.txt names it as the sitemap, and it answers with a page of HTML',
    });
  }
  if (site && robots && !robots.sitemaps.length) {
    facts.push({ at: shown(file), what: `it names no sitemap, and ${shown(map)} is one` });
  }
  if (site?.index) {
    // A site that has many of them makes them all in the same way.
    const next = site.entries.find(({ url }) => own(url))?.url;
    const part = next ? await maybe(next) : null;
    if (next) map = next;
    site = part?.answer.status === 200 ? sitemapOf(part.answer.body) : null;
    if (next && part && gone(part.answer.status)) {
      facts.push({
        at: shown(next),
        what: `the sitemap names it as a part of itself, and it answers with the status ${part.answer.status}`,
      });
    }
  }
  if (site && !site.index) {
    facts.push(...amiss(map, site.count, site.entries, own));
    const others = site.entries
      .map(({ url }) => url)
      .filter((url) => own(url) && url.href !== home.href && !secretsOf(url).length);
    const asked = some(others, PAGES).map(async (url) => ({
      url,
      answer: await ask(url).catch(() => null),
    }));
    for (const { url, answer } of await Promise.all(asked)) {
      if (!answer) continue;
      const next = onward(answer, url);
      const names = `the sitemap names it, and it`;
      if (gone(answer.status)) {
        facts.push({ at: shown(url), what: `${names} answers with the status ${answer.status}` });
      } else if (next && [301, 308].includes(answer.status) && !LOGIN.test(next.pathname)) {
        facts.push({
          at: shown(url),
          what: `${names} sends the visitor on for good to ${shown(next)}`,
        });
      } else if (answer.status === 200 && isHtml(answer)) note(url, answer, pageOf(answer.body));
    }
  }

  // The site with "www." and without. Where both show a page, the canonical address says which counts.
  const twin = new URL('/', home);
  twin.hostname = hosts.find((host) => host !== home.hostname) ?? home.hostname;
  const canonical = front.canonical !== null || /canonical/i.test(answer.headers['link'] ?? '');
  if (home.pathname === '/' && answer.status === 200 && !canonical) {
    const other = await ask(twin, 'HEAD').catch(() => null);
    if (other?.status === 200) {
      facts.push({
        at: shown(twin),
        what: `it shows a page, and so does ${shown(home)}. Neither sends the visitor on to the other, and the page names no canonical address`,
      });
    }
  }

  const pages = [...shared].map(([what, urls]) => ({ at: urls.map(shown).join(', '), what }));
  return [...pages, ...facts];
}

const KIND: Omit<Kind<Fact>, 'rules'> = {
  name: 'site',
  holds:
    'what GritShip found on the live site itself before this run, in its robots file, in its sitemap and on a few of its pages',
  seek: 'A fault that shows on the live site.',
  updates: false,
  strangers: false,
  row: ({ at, what }) => `- ${at}: ${what}.`,
};

const SEEN =
  '- A line in the data named site begins with an address, and what stood there follows. You can take it as seen. It says nothing of the pages that GritShip did not ask for.';
const MEANT =
  '- A site can do each of these things on purpose, such as an app behind a sign-in that no search engine is to list. When the product shows that it is meant so, file nothing about it.';
const REPO =
  '- File a task about such a line only when you find in the repository what makes it so. The evidence then names both: the address with what stood there, and the file with the line. The repository can be newer than the live site. When it is right there already, file nothing.';

/** Why the live site gave nothing, by what the request for its page threw. */
function whyOf(error: unknown): Unanswered {
  const name = error instanceof Error ? error.name : '';
  return name === 'TimeoutError' || name === 'AbortError' ? 'late' : 'offline';
}

/**
 * The faults of the live site, for Beacon. Null for a project whose owner named no live page.
 * Whatever goes wrong, the run goes on without them.
 */
export const site =
  (get: Get = read): Look =>
  (project, folder) => {
    const page = livePage(project, folder);
    const rules = project.repo ? [SEEN, REPO, MEANT] : [SEEN, MEANT];
    const found = async (url: string): Promise<Found<Fact>> => {
      const facts = await inspect(new URL(url), get).catch(whyOf);
      if (typeof facts === 'string') return { ok: false, why: facts, tool: null };
      const list = facts.slice(0, LINES);
      return { ok: true, list, more: facts.length - list.length };
    };
    return look({ ...KIND, rules }, () => (page ? found(page) : null))(project, folder);
  };
