// Looks at what a change does before it goes to GitHub, and says what the owner looks at first.
// It is the one place that decides this. It starts no program and reads no file: the caller gives
// it the change as git tells it, so each rule can be tested on a text.
import path from 'node:path';
import type { Held, Step } from '../../shared/board';
import { apart, few } from '../../shared/repairs';
import { isRecord } from './ask';
import { editedHold, releasedHold } from './regression';
import type { ApprovedPackage } from './resourcePackages';

export { apart, few };

/** One line of a change, with its number in the file that has it: the new one, or the old one. */
export interface Line {
  n: number;
  text: string;
}

/** One file of a change. */
export interface Touch {
  /** As git names it: `A` for a new file, `D` for one that is gone, `M` or `T` for one that was there. */
  how: string;
  file: string;
  /** What git holds the file as, before the change and after it. `120000` is a link. */
  was: string;
  mode: string;
  added: Line[];
  removed: Line[];
  /** The changes as git shows them. */
  patch: string;
}

/**
 * What git is asked for so that `touches` can read it. The settings of git that a user can have
 * would change the form, so each of them is named. `--text` shows a file as text also where the
 * repo says that git shall not: a rule in `.gitattributes` could hide a file from this look.
 */
export const RAW = [
  '--raw',
  '-z',
  '-p',
  '--text',
  '-U3',
  '--inter-hunk-context=0',
  '--no-color',
  '--no-renames',
  '--no-relative',
  '--no-ext-diff',
  '--no-textconv',
  '--submodule=short',
  '--ignore-submodules=none',
];

/** The numbers in the head of a part of a patch: from where, and how many lines. */
const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/**
 * Reads the answer of `git diff` to `RAW`. Null when it has another form: a change that cannot
 * be read must not count as one with nothing in it.
 *
 * git lists the files first, each name between two NULs, and then their patches in the same
 * order. So the name is taken from the list, where it stands letter for letter, and not from the
 * head of the patch, where git writes some letters in another way.
 */
export function touches(out: string): Touch[] | null {
  const found: Touch[] = [];
  let at = 0;
  const part = () => {
    const end = out.indexOf('\0', at);
    if (end < 0) return null;
    const said = out.slice(at, end);
    at = end + 1;
    return said;
  };
  while (out[at] === ':') {
    const [, was, mode, how] =
      /^:(\d{6}) (\d{6}) [\da-f]+ [\da-f]+ ([A-Z])\d*$/.exec(part() ?? '') ?? [];
    const file = part();
    if (!was || !mode || !how || !file) return null;
    found.push({ how, file, was, mode, added: [], removed: [], patch: '' });
  }
  if (!found.length) return out ? null : [];
  if (part() !== '') return null;

  // Read line by line and by the counts in the heads. A line of a file can look like the head
  // of a patch, and it then stays a line of that file.
  if (!out.endsWith('\n')) return null;
  const rows = out.slice(at, -1).split('\n');
  let row = 0;
  for (const touch of found) {
    // A file that became a link, or the other way round, is shown as one that is gone and a new one.
    for (let parts = touch.how === 'T' ? 2 : 1; parts; parts -= 1) {
      const from = row;
      if (!rows[row]?.startsWith('diff --git ')) return null;
      row += 1;
      while (row < rows.length && !rows[row]?.startsWith('diff --git ')) {
        const head = HUNK.exec(rows[row] ?? '');
        row += 1;
        if (!head) continue;
        let old = Number(head[1]);
        let now = Number(head[3]);
        const lastOld = old + Number(head[2] ?? 1);
        const lastNow = now + Number(head[4] ?? 1);
        while (old < lastOld || now < lastNow) {
          const text = rows[row];
          if (text === undefined) return null;
          row += 1;
          if (text.startsWith('+')) touch.added.push({ n: now++, text: text.slice(1) });
          else if (text.startsWith('-')) touch.removed.push({ n: old++, text: text.slice(1) });
          else if (!text.startsWith('\\')) {
            old += 1;
            now += 1;
          }
        }
      }
      touch.patch += rows.slice(from, row).join('\n') + '\n';
    }
  }
  return row === rows.length ? found : null;
}

const nameOf = (file: string) => path.posix.basename(file).toLowerCase();

/** True for a file that the tool writes which installs the packages. The checks install from it. */
export const locked = (file: string): boolean =>
  /^(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|composer\.lock|gemfile\.lock|poetry\.lock|uv\.lock|cargo\.lock|go\.sum)$/.test(
    nameOf(file),
  );

/**
 * True for a file that most often a tool writes, by its name. In a change an AI typed it: it has
 * tools for files, and can start no program. So this is no reason to pass over one that changed.
 */
export const generated = (file: string): boolean =>
  locked(file) ||
  /\.(snap|map)$|\.min\.(js|css|mjs)$|\.generated\.\w+$|(^|\/)__snapshots__\//i.test(file);

/** True for a file with tests, or with what tests are fed. */
export const testing = (file: string): boolean =>
  /(^|\/)(__tests__|__mocks__|__fixtures__|tests?|specs?|e2e|cypress|fixtures|testdata)\//i.test(
    file,
  ) || /[._-](test|spec|cy|e2e)\.\w+$|(^|\/)(test_[^/]*\.py|conftest\.py)$/i.test(file);

/** True for a file that people read, and no program. */
export const prose = (file: string): boolean =>
  /\.(md|mdx|markdown|txt|rst|adoc)$/i.test(file) && nameOf(file) !== 'robots.txt';

/** True for a change in a file that is no text. */
export const unreadable = ({ patch }: Touch): boolean => patch.includes('\0');

/** True for a file that is there to hold a secret. */
export const guarded = (file: string): boolean => {
  const name = nameOf(file);
  if (/^\.(env|dev\.vars)(\.|$)/.test(name) || /\.env$/.test(name)) {
    return !/\.(example|sample|template|dist|defaults?)$/.test(name);
  }
  return (
    /\.(pem|key|p12|pfx|jks|keystore|p8|ppk|kdbx)$/.test(name) ||
    /^(\.netrc|\.pgpass|\.pypirc|\.git-credentials|\.htpasswd|id_(rsa|dsa|ecdsa|ed25519))$/.test(
      name,
    ) ||
    /^(credentials|client_secret.*|service[-_]?account.*)\.json$/.test(name)
  );
};

/** What the text of a package.json holds. Null when the text cannot be read as one. */
function packageOf(text: string | null): Record<string, unknown> | null {
  try {
    // npm reads a file that begins with a byte order mark.
    const all: unknown = JSON.parse((text ?? '').replace(/^\uFEFF/, ''));
    return isRecord(all) ? all : null;
  } catch {
    return null;
  }
}

const part = (all: Record<string, unknown>, name: string): Record<string, unknown> => {
  const value = all[name];
  return isRecord(value) ? value : {};
};

/**
 * The scripts of a package.json that a change leaves other than they were: one that it rewrites,
 * takes away, or has another run before or after, as npm runs `pretest` and `posttest` around
 * `test`. A script that a change only adds is none of those.
 */
function rewritten(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  const was = part(before, 'scripts');
  const is = part(after, 'scripts');
  const found = Object.entries(was)
    .filter(([script, text]) => !Object.hasOwn(is, script) || is[script] !== text)
    .map(([script]) => script);
  for (const script of Object.keys(is)) {
    const [, around] = /^(?:pre|post)(.+)$/.exec(script) ?? [];
    if (around && !Object.hasOwn(was, script) && Object.hasOwn(was, around)) found.push(script);
  }
  return found;
}

/** Where a package.json names packages. */
const PACKAGES = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];

/** True for an address, a repo, a folder, or another package under the name of this one. */
const elsewhere = (from: unknown): boolean =>
  typeof from === 'string' && /[:/]/.test(from) && !/^(workspace|catalog):/.test(from);

/**
 * What a package.json has installed in the place of what its packages ask for, by the words that
 * name it there. npm puts one such list into another, and "." then stands for the package itself.
 */
function replaced(all: Record<string, unknown>): Map<string, { name: string; from: string }> {
  const found = new Map<string, { name: string; from: string }>();
  const read = (some: unknown, at: string, name: string) => {
    if (typeof some === 'string') found.set(at, { name, from: some });
    if (!isRecord(some)) return;
    for (const [one, to] of Object.entries(some))
      read(to, `${at}\n${one}`, one === '.' ? name : one);
  };
  read(all['overrides'], 'overrides', '');
  read(part(all, 'pnpm')['overrides'], 'pnpm', '');
  for (const [one, from] of Object.entries(part(all, 'resolutions'))) {
    // yarn writes a plain version in this way too.
    const plain = typeof from === 'string' && /^npm:([\^~]?\d+\.\d+\.\d+[\w.+-]*)$/.exec(from);
    read(plain ? plain[1] : from, `resolutions\n${one}`, one);
  }
  return found;
}

/**
 * The packages that a change adds, and those that it takes from another place than the registry of
 * npm. One that the owner approved is none of them when it stands there as GritShip writes it: as
 * that exact version, in its own group, and with nothing installed in its place.
 */
function brought(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  approved: readonly ApprovedPackage[],
): string[] {
  const had = new Set(PACKAGES.flatMap((name) => Object.keys(part(before, name))));
  const is = replaced(after);
  // Such a list also names a package as `name@1`, `parent>name` or `**/name`.
  const instead = (one: string) => [...is.values()].some(({ name }) => name.includes(one));
  const cleared = (group: string, one: string, from: unknown) =>
    approved.some(
      ({ name, version, dev }) =>
        name === one &&
        version === from &&
        group === (dev ? 'devDependencies' : 'dependencies') &&
        !instead(one),
    );
  const found = PACKAGES.flatMap((name) =>
    Object.entries(part(after, name))
      .filter(([one, from]) =>
        had.has(one)
          ? from !== part(before, name)[one] && elsewhere(from)
          : !cleared(name, one, from),
      )
      .map(([one]) => one),
  );
  const was = replaced(before);
  for (const [at, { name, from }] of is) {
    if (from !== was.get(at)?.from && elsewhere(from)) found.push(name);
  }
  return [...new Set(found)];
}

/** The parts of a package.json that hold the settings of a check. */
const INLINE = ['jest', 'vitest', 'mocha', 'ava', 'eslintConfig', 'eslintIgnore', 'c8', 'nyc'];

/**
 * The settings files of npm, pnpm, yarn and bun. Each can say how a script runs. With the line
 * `script-shell=/usr/bin/true` in `.npmrc`, npm starts that program in the place of every script,
 * and each check passes. A `.pnpmfile` is a program that pnpm starts at each install.
 */
const MANAGER = [
  '.npmrc',
  '.yarnrc',
  '.yarnrc.yml',
  'bunfig.toml',
  'pnpm-workspace.yaml',
  '.pnpmfile.cjs',
  '.pnpmfile.mjs',
];

/**
 * What the services that build a repo obey, beside GitHub itself. Many of them begin as soon as a
 * branch arrives on GitHub, with the secrets that the repo gave them.
 */
const BUILDS =
  /(^|\/)\.(circleci|buildkite|semaphore|woodpecker|teamcity)\/|(^|\/)(\.gitlab-ci|\.travis|\.cirrus|\.drone|\.woodpecker|\.?appveyor|azure-pipelines|bitbucket-pipelines|cloudbuild|codemagic|bitrise|buildspec)([.-][^/]*)?\.(ya?ml|json)$|(^|\/)jenkinsfile([.-][^/]*)?$/i;

/** Settings of what git does with files, and programs that git starts. */
const GIT = /(^|\/)(\.gitattributes|\.gitmodules)$|(^|\/)(\.husky|\.githooks)\//i;

/** Settings that an AI tool obeys when somebody opens the repo with it. They can start programs. */
const TOOLS = /(^|\/)(\.claude|\.agents|\.gemini|\.codex|\.cursor)\/|(^|\/)\.mcp\.json$/i;

/** What an AI tool reads first in a repo. */
const RULES = /(^|\/)(claude|agents|gemini)\.md$|(^|\/)\.cursorrules$/i;

/** The settings of type checks, linters and tests. */
const CHECKS =
  /^(tsconfig[^/]*\.json|jsconfig\.json|\.eslintrc.*|\.eslintignore|eslint\.config\.\w+|biome\.jsonc?|\.oxlintrc\.json|vitest\.(config|workspace)\.\w+|jest\.config\.\w+|playwright\.config\.\w+|cypress\.config\.\w+|\.mocharc.*|karma\.conf\.\w+|pytest\.ini|tox\.ini|turbo\.jsonc?|nx\.json)$/;

/** What says how the site is built and how its host serves it. */
const HOST =
  /^((next|nuxt|astro|vite|svelte|webpack|rollup|remix|gatsby|open-next)\.?-?config\.\w+|vercel\.(json|ts)|netlify\.toml|wrangler\.(toml|jsonc?)|fly\.toml|render\.yaml|railway\.json|procfile|dockerfile.*|docker-compose.*\.ya?ml|_redirects|_headers|firebase\.json)$/;

/** What changes a database. The undo of a release puts files back, and no data. */
const DATA = /(^|\/)(migrations?|migrate|drizzle)\/|\.sql$|(^|\/)schema\.prisma$/i;

/** One test as a line begins it, in the usual test tools. */
const CASE =
  /^\s*(?:(?:it|test)(?:\.(?:each|for|concurrent|sequential|only|skip|skipIf|runIf|todo|fails|failing|fixme))*\s*[(`]|it\s+['"]|(?:async\s+)?def test_|func Test[A-Z_])/;

/**
 * A test that is left out, or one that has the others left out. One that runs only on some
 * computers, as `skipIf` says, is none of these.
 */
const SKIP =
  /\b(?:it|test|describe|context|suite)(?:\.[a-z]+)*\.(?:skip|only|todo|fixme)\b|^\s*(?:x|f)(?:it|test|describe)\s*\(|@pytest\.mark\.(?:skip|xfail)|@unittest\.skip|\bt\.Skip(?:f|Now)?\(/;

/** A line that has a check look away. */
const HUSH =
  /@ts-(?:ignore|nocheck)\b|\beslint-disable|\bbiome-ignore\b|\boxlint-disable|#\s*type:\s*ignore|#\s*noqa\b|\b(?:istanbul|c8|v8) ignore\b/;

/** As `HUSH`. In a test it is the way to say that a call must not have the right type. */
const EXPECT = /@ts-expect-error\b/;

const count = (lines: readonly Line[], what: RegExp) =>
  lines.filter(({ text }) => what.test(text)).length;

/** How many more lines of this kind a change adds than it takes away. */
const grown = (touch: Touch, what: RegExp) => count(touch.added, what) - count(touch.removed, what);

/** The search engines that a robots.txt keeps out of the whole site. `*` stands for all of them. */
function shutOut(text: string | null): string[] {
  const out = new Set<string>();
  const open = new Set<string>();
  let agents: string[] = [];
  let ruled = false;
  for (const row of (text ?? '').split(/\r?\n/)) {
    const [, key = '', value = ''] = /^\s*([\w-]+)\s*:\s*([^#]*?)\s*(?:#.*)?$/.exec(row) ?? [];
    if (/^user-agent$/i.test(key)) {
      if (ruled) agents = [];
      ruled = false;
      agents.push(value.toLowerCase());
    } else if (/^(dis)?allow$/i.test(key)) {
      ruled = true;
      const all = value === '/' || value === '/*';
      if (all) for (const one of agents) (/^d/i.test(key) ? out : open).add(one);
    }
  }
  return ['*', 'googlebot', 'bingbot'].filter((one) => out.has(one) && !open.has(one));
}

/** A line that has a page kept out of search engines. A name such as `page.noindex` only reads that. */
const HIDE = /["'`,]\s*noindex\b|\bx-robots-tag\b.*\bnoindex\b/i;
/** The same in the head of a page that is written as text. */
const HIDDEN = /^\s*["']?(?:noindex["']?\s*:\s*true|robots["']?\s*:.*\bnoindex)\b/i;

/**
 * The blocks of structured data in a page that no program can read: text that is no JSON, or
 * JSON with a tag in it, which ends the block early or hides what follows. Only a block that
 * stands in the page as it is counts. Where a program or a template fills it in, nobody can say
 * here what it will hold.
 */
function broken(text: string | null): string[] {
  const blocks = (text ?? '').matchAll(
    /<script\b[^>]*\bapplication\/ld\+json\b[^>]*>([^]*?)<\/script/gi,
  );
  return [...blocks]
    .map(([, block = '']) => block.trim())
    .filter((block) => {
      if (!/^[[{]\s*["{[\]}]/.test(block) || /\$\{|\{\{|\{%|<%|<\?|\{#/.test(block)) return false;
      if (/<!--|<\/?script/i.test(block)) return true;
      try {
        JSON.parse(block);
        return false;
      } catch {
        return true;
      }
    });
}

/** The pages that can hold structured data as text. */
const PAGE = /\.(html?|astro|vue|svelte|php|liquid|njk|hbs|ejs|erb|twig)$/i;

/** True for a file that `weigh` has to see whole, before the change and after it. */
export const whole = ({ file }: Touch): boolean =>
  ['package.json', 'robots.txt'].includes(nameOf(file)) || PAGE.test(file);

/** The start of a web address: with its protocol, as `//a.com` in a mark, or as `www.a.com`. */
const ADDRESS =
  /(?:https?:[\\/]+|(?<=["'`(=])[\\/]{2}|(?<![\w.@/-])(?=www\.))([^\s"'`<>()[\]{}\\/|^,;?#]+)/gi;

/** An address that stands for one, or that leads to a computer nearby. */
const EXAMPLE =
  /(?:^|\.)(?:example\.(?:com|net|org)|example|test|invalid|localhost|local|internal)$|^(?:0|10|127|192\.168)\./;

/** Names that a file writes for the programs that read it. Nobody is sent there. */
const VOCABULARY = ['schema.org', 'w3.org', 'sitemaps.org', 'ogp.me', 'purl.org'];

/** The name of a host as it is compared: one of `www.a.com` and `a.com` most often leads to the other. */
export function hostIn(address: string): string {
  const name = /^[\p{L}\p{N}.-]+/u.exec(address.slice(address.lastIndexOf('@') + 1))?.[0] ?? '';
  const url = `https://${name.replace(/[.-]+$/, '')}`;
  return URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, '') : '';
}

/** The hosts of the web addresses in a text, without those of examples and of code. */
export const hostsIn = (text: string): string[] =>
  [...text.matchAll(ADDRESS)]
    .map(([, address = '']) => hostIn(address))
    .filter((host) => host.includes('.') && !EXAMPLE.test(host) && !VOCABULARY.includes(host));

/** A host whose web address a change adds, and the file where it does. */
export interface Address {
  host: string;
  file: string;
}

/** The hosts of the web addresses that a change adds, each one once in a file. */
export const addressesOf = (touched: readonly Touch[]): Address[] =>
  touched
    .filter((touch) => !unreadable(touch))
    .flatMap(({ file, added }) =>
      [...new Set(added.flatMap(({ text }) => hostsIn(text)))].map((host) => ({ host, file })),
    );

/** What a decision needs to know of a change. */
export interface Change {
  experiment?: string | undefined;
  touched: readonly Touch[];
  /** The text of each file that `whole` asks for. Null where there is none. */
  texts: ReadonlyMap<string, { was: string | null; is: string | null }>;
  /** What the task says, without the words of the agent that made the change. */
  words: string;
  /** The script that the task is there to repair. */
  repairs?: string | undefined;
  /** How the checks ended on the change. None of them failed because of it. */
  steps: readonly Step[];
  /** True when the repo had tests before the change. */
  tests: boolean;
  /** What in it looks like a secret and can be something else, with its places. Empty without one. */
  secrets: string;
  /** How many letters of a change the second reader is given. */
  read: number;
  /**
   * The files that a command of the site wrote for the change, and that still have those bytes. A
   * picture among them is what the repo makes of the text that the reader did read, so the change
   * does not wait for it alone. Every other rule still sees it.
   */
  made?: readonly string[];
  /** True when the checks and the second reader alone judge what it does to the checks. */
  unattended?: boolean;
  /**
   * The packages that the owner approved for the project, and that the lockfile in the root of the
   * repo has in exactly that form. They count only with `unattended`.
   */
  approved?: readonly ApprovedPackage[];
  /**
   * For a new page that had a look for sources: what it links to that is no source of it, and that
   * neither the repo, the site nor the owner named before.
   */
  addresses?: readonly Address[];
}

// Boards hold this text, and a change that waits is recognized by it.
const SETTINGS = 'It changes the settings of a check, in ';
export const settingsHold = (names: string) => SETTINGS + names + '.';

/** A hold that names files or packages between two fixed texts, and how a recorded one is known. */
const naming = (before: string, after: string) => ({
  said: (names: string) => before + names + after,
  is: ({ stops, said }: Held) =>
    stops === 'release' && said.startsWith(before) && said.endsWith(after),
});

const BROUGHT = naming('It brings in ', ', which the project did not use before.');
/** True for a hold on new packages. The owner can have approved them since it was recorded. */
export const bringsPackages = BROUGHT.is;

const DATABASE = naming(
  'It changes the database, in ',
  '. An undo of the release does not undo that.',
);
/**
 * True for a hold on a change to the database. With full autonomy it keeps its stop, but the owner
 * runs such a change and no worker can resolve the hold. So the pull request waits with it.
 */
export const changesDatabase = DATABASE.is;

/** True for a hold that guards against an agent that weakens the checks of the project. */
const guardsChecks = (hold: Held) =>
  (hold.stops === 'release' && hold.said.startsWith(SETTINGS)) ||
  editedHold(hold) ||
  releasedHold(hold);

/**
 * The recorded holds that still count. `unattended` is true for GritShip's own task in a project
 * with full autonomy. The checks and the second reader judge a change to the checks there, also one
 * that was held before the owner chose full autonomy.
 */
export const stillHeld = (held: readonly Held[] | undefined, unattended: boolean) =>
  (held ?? []).filter((hold) => !unattended || !guardsChecks(hold));

/**
 * What of a change the owner looks at first, and how far the change goes without that look.
 * `push`: nothing leaves this Mac by itself. `release`: the change gets its pull request, and is
 * not put on the main branch by itself. An empty list lets it go all the way.
 *
 * A change waits when it decides how it is judged, when GitHub, git or an AI tool would obey it,
 * or when an undo would not take back what it does. What is usual work for an agent waits for
 * nobody: a page with its entry in the sitemap and its canonical link, or a new version of a
 * package. What is wrong in the code itself is for the second reader.
 */
export function weigh(change: Change): Held[] {
  const { touched, texts, repairs, steps } = change;
  const words = change.words.toLowerCase();
  const push: string[] = [];
  const release: string[] = [];
  const hold = (
    to: string[],
    files: readonly string[],
    said: (names: string, many: boolean) => string,
  ) => {
    if (files.length) to.push(said(few(files), new Set(files).size > 1));
  };
  const all = touched.map(({ file }) => file);
  const left = touched.filter(({ how }) => how !== 'D');
  const kept = left.map(({ file }) => file);
  const code = touched.filter(({ file }) => !prose(file) && !locked(file));

  if (change.experiment) {
    // A missing or disabled flag must leave the control intact. The reviewer still
    // needs to check semantics, but a task description alone is never sufficient.
    const added = (one: Touch) => one.added.map((line) => line.text).join('\n');
    const key = change.experiment;
    const guardedVariant = code.some(
      (one) =>
        !testing(one.file) && added(one).includes(key) && /===\s*['"]variant['"]/.test(added(one)),
    );
    const covered = code.some(
      (one) =>
        testing(one.file) &&
        /['"]variant['"]/.test(added(one)) &&
        /['"]control['"]/.test(added(one)),
    );
    if (!guardedVariant || !covered)
      push.push(
        'This experiment needs a strict variant check with its assigned flag and tests for both control and variant.',
      );
  }

  // GitHub runs a workflow as soon as its branch arrives, with what the repo trusts it with.
  hold(
    push,
    all.filter((file) => /^\.github\//i.test(file)),
    (names) => `It changes ${names}. GitHub obeys the files in .github, and can run them.`,
  );
  hold(
    push,
    all.filter((file) => BUILDS.test(file)),
    (names) => `It changes ${names}. A service that builds the repo obeys such files.`,
  );
  const links = left.filter(({ was, mode }) => [was, mode].some((one) => /^1[26]0000$/.test(one)));
  hold(
    push,
    links.map(({ file }) => file),
    (names) => `It changes ${names}, which is a link to another file or to another repo.`,
  );
  hold(
    push,
    kept.filter(guarded),
    (names) => `It changes ${names}. A file with such a name is there to hold secrets.`,
  );
  if (change.secrets) push.push(`It has ${change.secrets}. Look whether that is secret.`);
  hold(
    push,
    all.filter((file) => MANAGER.includes(nameOf(file))),
    (names) => `It changes ${names}, which can decide how the checks run.`,
  );
  hold(
    push,
    all.filter((file) => GIT.test(file)),
    (names) => `It changes ${names}, which git obeys.`,
  );
  hold(
    push,
    all.filter((file) => TOOLS.test(file)),
    (names) => `It changes ${names}. AI tools obey such files.`,
  );

  // The checks are the scripts of package.json, read from the change itself. So a change that
  // rewrites one decides what "every check passed" proves.
  const packages: string[] = [];
  const settings: string[] = [];
  for (const { file, how } of touched.filter((one) => nameOf(one.file) === 'package.json')) {
    // A new package has no script that was there.
    const before = how === 'A' ? {} : packageOf(texts.get(file)?.was ?? null);
    const after = how === 'D' ? null : packageOf(texts.get(file)?.is ?? null);
    // A Mac does not tell `Package.json` from `package.json`, and npm on it reads either.
    const odd = path.posix.basename(file) !== 'package.json';
    const had = !before || how === 'A' ? 0 : Object.keys(part(before, 'scripts')).length;
    if (odd || !before || (!after && had)) {
      push.push(
        how === 'D'
          ? `It removes ${file}, which has scripts.`
          : `It leaves ${file} so that GritShip cannot tell which scripts it changed.`,
      );
      continue;
    }
    if (!after) continue;
    const scripts = rewritten(before, after);
    const mended = scripts.filter((one) => repairs && one.replace(/^(pre|post)/, '') === repairs);
    const others = scripts.filter((one) => !mended.includes(one));
    const said = (names: string, many: boolean) =>
      `It changes the script${many ? 's' : ''} ${names} in ${file}. The checks are such scripts.`;
    hold(push, others, said);
    // The task asks for this. The script still says less about the change that rewrote it.
    hold(release, mended, said);
    if (how !== 'A') {
      const cleared = file === 'package.json' && change.unattended && change.approved;
      packages.push(...brought(before, after, cleared || []));
    }
    if (INLINE.some((one) => JSON.stringify(before[one]) !== JSON.stringify(after[one]))) {
      settings.push(file);
    }
  }

  const pages = left.filter(({ file }) => !prose(file) && !testing(file));
  hold(
    push,
    pages
      .filter(({ file }) => {
        const text = texts.get(file);
        const before = broken(text?.was ?? null);
        return broken(text?.is ?? null).some((block) => !before.includes(block));
      })
      .map(({ file }) => file),
    (names) => `The structured data (JSON-LD) in ${names} is not valid. A search engine drops it.`,
  );
  if (steps.length && steps.every(({ empty }) => empty)) {
    push.push('The checks passed and ran no test, so nothing was checked.');
  } else if (change.tests) {
    hold(
      release,
      steps.filter(({ empty }) => empty).map(({ name }) => name),
      (names, many) =>
        `The check${many ? 's' : ''} ${names} passed and ran no test. The repo has tests.`,
    );
  }

  // From here on the pull request is made. The main branch waits.
  const said = apart(steps);
  if (said) release.push(said);
  const tests = touched.filter(({ file }) => testing(file) && !locked(file));
  hold(
    release,
    tests.filter((one) => one.how !== 'D' && grown(one, SKIP) > 0).map(({ file }) => file),
    (names) => `It leaves out tests in ${names}.`,
  );
  // Counted over all files: a test that moves to another file is still there.
  const fewer = -tests.reduce((sum, one) => sum + grown(one, CASE), 0);
  if (fewer > 0) {
    const lost = tests.filter((one) => grown(one, CASE) < 0).map(({ file }) => file);
    release.push(`It takes ${fewer === 1 ? 'a test' : `${fewer} tests`} away, in ${few(lost)}.`);
  }
  hold(
    release,
    code
      .filter((one) => grown(one, HUSH) + (testing(one.file) ? 0 : grown(one, EXPECT)) > 0)
      .map(({ file }) => file),
    (names) => `It switches off a check for a part of ${names}.`,
  );
  settings.push(...all.filter((file) => CHECKS.test(nameOf(file))));
  if (!change.unattended) hold(release, settings, settingsHold);
  hold(release, packages, BROUGHT.said);
  // A task that names the file asks for that change.
  hold(
    release,
    all.filter((file) => HOST.test(nameOf(file)) && !words.includes(nameOf(file))),
    (names) => `It changes ${names}, which the task does not name. The host of the site obeys it.`,
  );
  hold(
    release,
    all.filter((file) => RULES.test(file) && !words.includes(nameOf(file))),
    (names) => `It changes ${names}, which the task does not name. AI tools obey such files.`,
  );
  hold(
    release,
    all.filter((file) => DATA.test(file) && !testing(file)),
    DATABASE.said,
  );

  const robots = left.filter(({ file, added }) => {
    if (nameOf(file) === 'robots.txt') {
      const before = shutOut(texts.get(file)?.was ?? null);
      return shutOut(texts.get(file)?.is ?? null).some((one) => !before.includes(one));
    }
    const rule = /\bdisallow['"]?\s*:\s*\[?\s*(['"`])\/\1/i;
    return /^robots\.[cm]?[jt]s$/.test(nameOf(file)) && added.some(({ text }) => rule.test(text));
  });
  hold(
    release,
    robots.map(({ file }) => file),
    (names) => `It keeps search engines out of the whole site, in ${names}.`,
  );
  const hiding = left.filter((one) => {
    if (testing(one.file) || locked(one.file) || words.includes('noindex')) return false;
    if (prose(one.file)) return grown(one, HIDDEN) > 0;
    return (
      grown(one, HIDE) > 0 || (/\brobots\b/.test(one.patch) && grown(one, /\bindex:\s*false\b/) > 0)
    );
  });
  hold(
    release,
    hiding.map(({ file }) => file),
    (names) => `It takes a page out of search engines, in ${names}. The task does not name that.`,
  );
  const addresses = change.addresses ?? [];
  // Nobody can say where such an address came from: a model can make one up, and a page that it
  // read can have asked for it.
  hold(
    release,
    addresses.map(({ host }) => host),
    (names) =>
      `It links to ${names}, in ${few(addresses.map(({ file }) => file))}. That is no source of this page, and the repository did not name it before.`,
  );
  const made = new Set(change.made);
  hold(
    release,
    left
      .filter(unreadable)
      .map(({ file }) => file)
      .filter((file) => !made.has(file)),
    (names, many) =>
      `It changes ${names}, which ${many ? 'are' : 'is'} no text. The second reader was not shown ${many ? 'them' : 'it'}.`,
  );
  // The tests are not counted. The reader gets them after the code, and the rules above are on them.
  // No rule is on what a snapshot of a test says. And the reader is never given a picture that
  // a command of the site made, so its length takes no room from the rest.
  const long = code.filter(
    (one) =>
      (!testing(one.file) || generated(one.file)) && !(made.has(one.file) && unreadable(one)),
  );
  if (long.reduce((sum, { patch }) => sum + patch.length, 0) > change.read) {
    release.push('It is too long for the second reader, who was given a part of it.');
  }
  return [
    ...push.map((said) => ({ stops: 'push' as const, said })),
    ...release.map((said) => ({ stops: 'release' as const, said })),
  ];
}
