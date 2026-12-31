// Release permission and the live page are separate. A verified URL alone never permits a
// default-branch write. The owner can also name a script of the repo that then tests the
// live site. No AI is asked here, and no AI can turn the switch or name the script: its file is
// outside the folder of every job.
import fs from 'node:fs';
import path from 'node:path';
import type { LiveIssue, Project } from '../../shared/project';
import type { Release, Turned, Unturned } from '../../shared/release';
import { automatic, toggle } from '../../shared/autonomy';
import { autonomyOf, saveAutonomy } from './autonomy';
import { parseWorkflow } from '../../shared/workflow';
import { isRecord } from './ask';
import { write } from './atomic';
import { halted } from './exec';
import { ask, Inner, innerName, only, visit, type Asking } from './outer';
import { find } from './profile';
import { oneOf } from './one';
import { policy } from './sentinelPolicy';
import { projectsRoot, target } from './project';

/** The time between two looks at the live page after a release. */
export const PACE = 30_000;
/** How many looks the test of a release has, when the page answers at its end. */
export const LOOKS = 20;
/**
 * After this many looks in a row without an answer, the page counts as broken. Fewer are no
 * proof: a host can drop a look while it puts a release in place.
 */
export const STRIKES = 4;
/**
 * After this many looks in a row without a network, an hour, nobody waits for it any more. The
 * agent that released can do no other work meanwhile.
 */
export const AWAY = 120;

const OFF: Release = { on: false, url: null };

const fileOf = (folder: string) => path.join(folder, 'release.json');

/**
 * The name of a script of package.json, or null. The name becomes part of an order to npm, so
 * only a plain one is taken. One that begins with a dash would be read as an option there:
 * `npm run --if-present` runs no script and ends well, which would look like a test that passed.
 */
function scriptName(value: unknown): string | null {
  const name = typeof value === 'string' ? value.trim() : '';
  return /^[\w:.][\w:.-]{0,63}$/.test(name) ? name : null;
}

interface StoredRelease extends Release {
  approved?: 'direct' | 'merge';
  suspended?: boolean;
}

// Read older files losslessly. A stored switch is not permission to write.
export function stateOf(folder: string): StoredRelease {
  let saved: unknown;
  try {
    saved = JSON.parse(fs.readFileSync(fileOf(folder), 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') saved = OFF;
    else return { ...OFF, suspended: true };
  }
  if (!isRecord(saved)) return { ...OFF, suspended: true };
  // The address is asked for by this Mac, so one from the file is checked like one that was typed.
  const to = target(saved['url']);
  const url = to.kind === 'site' ? to.url : null;
  const script = scriptName(saved['script']);
  // A damaged requirement must keep a release on hold until the owner replaces it.
  const workflow = Object.hasOwn(saved, 'workflow')
    ? {
        workflow:
          typeof saved.workflow === 'string' && parseWorkflow(saved.workflow)
            ? saved.workflow
            : 'Invalid workflow',
      }
    : {};
  return {
    on: saved.on === true && url !== null,
    ...(saved.approved === 'merge' || saved.approved === 'direct'
      ? { approved: saved.approved }
      : {}),
    ...((saved.suspended !== undefined || (!url && saved.url !== null)) && { suspended: true }),
    url,
    ...workflow,
    ...(script ? { script } : {}),
  };
}

/**
 * The address of the live page of a project, as the owner gave it: the site of a website, and for a
 * repo the page that releases are tested on, also while the release is switched off. Null when the
 * owner named none.
 */
export const livePage = (project: Pick<Project, 'repo' | 'site'>, folder: string): string | null =>
  project.repo ? stateOf(folder).url : project.site;

// The Standard switch used to be set by a successful URL check. Only a
// deliberate grant can distinguish a release from monitoring on those Macs.
export function effective(folder: string): Release {
  return resolveRelease(folder, stateOf(folder));
}

function resolveRelease(folder: string, saved: StoredRelease): Release {
  const { on, approved, suspended, ...checks } = saved;
  const choice = autonomyOf(folder);
  const viaPull = policy(folder).requirePull;
  const route = viaPull ? 'merge' : 'direct';
  const enabled = choice
    ? automatic(choice, 'releases') &&
      (!choice.delivery || choice.delivery === route) &&
      (!!checks.url || !checks.script)
    : on && approved === route;
  return {
    ...checks,
    on: !suspended && enabled && !oneOf(folder),
    ...(!choice && on && !approved && { confirm: true }),
  };
}

const verifying = new Map<string, symbol>();

export function clearReleaseGrant(folder: string) {
  verifying.delete(folder);
  const { url, script, workflow, on, approved, suspended } = stateOf(folder);
  if (approved || on || (suspended && fs.existsSync(fileOf(folder))))
    save(folder, { on: false, url, script, workflow });
}

function save(folder: string, release: StoredRelease): void {
  write(fileOf(folder), release);
}

/** Page speed can reuse a release page, but cannot verify a new one for automatic releases. */
export function namePage(folder: string, url: unknown): 'link' | 'verify' | undefined {
  const now = effective(folder);
  if (now.on) return now.url === null ? 'link' : undefined;
  const to = target(url);
  if (to.kind !== 'site') return 'link';
  const choice = autonomyOf(folder);
  if (choice && automatic(choice, 'releases')) return 'verify';
  verifying.delete(folder);
  save(folder, { on: false, url: to.url, script: now.script, workflow: now.workflow });
}

/**
 * True when a page answers as it does for a visitor: with the page, also after the site sent
 * the visitor on. An error page is no answer, and neither is a page that asks for a sign-in.
 * Nothing of the page is read or kept.
 *
 * The host of the address is called wherever it is. The owner named it, and in a private network
 * with names of its own it can have an address of that network. A release must not be undone for
 * that. A page that sends its visitors to a machine of such a network does not answer.
 */
export async function fine(
  url: string,
  timeout = 15_000,
  known?: Asking['known'],
  revision?: Asking['revision'],
): Promise<boolean> {
  try {
    const status = await visit(url, { timeout, known: known ?? only(url), revision });
    return status >= 200 && status < 300;
  } catch {
    return false;
  }
}

/** The same for a page that the owner names now. That one has to be on the internet itself. */
const fineOutside = (url: string) => fine(url, undefined, () => false);

/** Keep a valid address for page checks even if the site is down when the repo is added. */
export async function prepareRelease(
  folder: string,
  url: unknown,
  look = fineOutside,
): Promise<LiveIssue | undefined> {
  if (url === undefined || (typeof url === 'string' && !url.trim())) {
    if (autonomyOf(folder)) save(folder, OFF);
    return;
  }
  const to = target(url);
  if (to.kind !== 'site' || innerName(to.host)) return 'link';
  const answered = await look(to.url);
  save(folder, { on: false, url: to.url });
  return answered ? undefined : 'down';
}

/**
 * True when this Mac reaches the internet now. GitHub is asked, because an undo of a release
 * needs GitHub too. Any answer counts, also an error. Nothing of the answer is read or kept.
 */
export async function online(url = 'https://github.com/', timeout = 10_000): Promise<boolean> {
  try {
    const response = await fetch(url, {
      method: 'HEAD',
      redirect: 'manual',
      signal: AbortSignal.timeout(timeout),
    });
    await response.body?.cancel();
    return true;
  } catch {
    return false;
  }
}

/**
 * Where a page sends a visitor on to, or null when it sends the visitor nowhere. No machine in
 * the network of this Mac is asked: a site can name one as its next page. It throws when the page
 * gave no answer: nobody knows then where it leads.
 */
export async function onward(
  url: string,
  timeout = 15_000,
  known?: Asking['known'],
): Promise<string | null> {
  try {
    return (await ask(url, { timeout, known })).onward;
  } catch (error) {
    if (error instanceof Inner) return null;
    throw error;
  }
}

/**
 * The hosts that a visitor of a page gets to, each with its port of https: the one of the
 * address, and each one that the site sends the visitor on to. The test of the owner reaches
 * these and no other. So a host of a network at home is left out, whatever the site says. It
 * throws when one of the pages gave no answer.
 */
export async function hosts(url: string, ask = onward): Promise<string[]> {
  const found = new Set<string>();
  const asked = new Set<string>();
  for (let next: string | null = url; next && !asked.has(next) && asked.size < 10;) {
    // The address of a page on the web, and of nothing else.
    if (target(next).kind !== 'site') break;
    const at = new URL(next);
    found.add(`${at.hostname}:${(at.protocol === 'https:' && at.port) || '443'}`);
    asked.add(next);
    const to = await ask(next);
    // A site can name the next page without its host.
    next = to && URL.canParse(to, next) ? new URL(to, next).href : null;
  }
  return [...found];
}

/**
 * Watches a page after a release. True when it still answers at the end, and false as soon as
 * it gave no answer several times in a row. While the last look got no answer, the watch goes
 * on: it ends with a page that answers, or with one that counts as broken.
 *
 * A look without an answer counts against the page only when this Mac is online in that moment.
 * A Mac that wakes from its sleep can be without a network for minutes, and a release that did
 * no harm must not be undone for that. While the Mac has no network, the watch waits, for an hour
 * at most. Then it ends with null: nobody knows how the page is.
 *
 * A stop by the owner does not end the watch, for it is what undoes a release that broke. But
 * without a network it can undo nothing, so after a stop it waits only as long as for a page.
 */
export async function holds(
  url: string,
  look: (url: string) => Promise<boolean>,
  pause: (ms: number) => Promise<void>,
  isOnline: () => Promise<boolean>,
): Promise<boolean | null> {
  let missed = 0;
  let away = 0;
  for (let looks = 1; ; looks++) {
    await pause(PACE);
    if (await look(url)) {
      missed = 0;
      away = 0;
      if (looks >= LOOKS) return true;
    } else if (await isOnline()) {
      away = 0;
      if (++missed >= STRIKES) return false;
    } else if (++away >= (halted() ? STRIKES : AWAY)) return null;
  }
}

export interface Io {
  /** The folder that holds the projects. */
  root: string;
  /** Looks at a page once. True when it answers. */
  look: (url: string) => Promise<boolean>;
}

/** The release switch of a project. Off for a project that is not there. */
export function known(name: unknown, root = projectsRoot): Release {
  const project = find(name, root);
  return project?.repo ? effective(path.join(root, project.name)) : OFF;
}

/**
 * Switches the release on or off for a project. It goes on only with the address of a page
 * that answers now: that page is what a release is tested on. Switched off, it keeps the
 * address for the next time.
 */
export async function turn(
  name: unknown,
  on: unknown,
  url: unknown,
  io: Partial<Io> = {},
): Promise<Turned> {
  const { root = projectsRoot, look = fineOutside } = io;
  const project = find(name, root);
  if (!project) return { ok: false, why: 'unknown', release: OFF };
  const folder = path.join(root, project.name);
  const not = (why: Unturned): Turned => ({ ok: false, why, release: effective(folder) });
  if (!project.repo) return not('repo');
  if (on === true && oneOf(folder)) return not('changed');
  const route = policy(folder).requirePull ? 'merge' : 'direct';
  const operation = Symbol();
  verifying.set(folder, operation);
  try {
    let page = stateOf(folder).url;
    if (on === true) {
      const to = target(url);
      if (to.kind !== 'site') return not('link');
      if (!(await look(to.url))) return not('down');
      page = to.url;
    }
    const current = find(name, root);
    if (
      verifying.get(folder) !== operation ||
      !current ||
      current.added !== project.added ||
      current.repo !== project.repo ||
      policy(folder).requirePull !== (route === 'merge')
    )
      return not('changed');
    const { script, workflow } = stateOf(folder);
    const choice = autonomyOf(folder);
    // A temporary project policy must never leave a grant behind in Standard.
    save(folder, {
      on: on === true && !choice,
      url: page,
      script,
      workflow,
      ...(on === true && !choice && { approved: route }),
    });
    if (choice) {
      const next =
        automatic(choice, 'releases') === (on === true) ? choice : toggle(choice, 'releases');
      saveAutonomy(folder, { ...next, delivery: on === true ? route : 'review' });
    }
    return { ok: true, release: effective(folder) };
  } finally {
    if (verifying.get(folder) === operation) verifying.delete(folder);
  }
}

/**
 * Names the script of the repo that tests the live site after a release, or takes it away when
 * the name is empty. The switch itself stays as it is. Whether the repo has such a script shows
 * at the release: the script is the one of the commit that was released.
 */
export function choose(
  name: unknown,
  script: unknown,
  root = projectsRoot,
  workflow?: unknown,
): Turned {
  const project = find(name, root);
  if (!project) return { ok: false, why: 'unknown', release: OFF };
  const folder = path.join(root, project.name);
  const now = effective(folder);
  if (!project.repo) return { ok: false, why: 'repo', release: now };
  const none = typeof script === 'string' && script.trim() === '';
  const named = scriptName(script);
  if (!none && !named) return { ok: false, why: 'script', release: now };
  const release = stateOf(folder);
  if (named) release.script = named;
  else delete release.script;
  if (workflow !== undefined) {
    if (typeof workflow !== 'string' || (workflow.trim() && !parseWorkflow(workflow)))
      return { ok: false, why: 'workflow', release: now };
    if (workflow.trim()) release.workflow = workflow.trim();
    else delete release.workflow;
  }
  if (!now.on && !now.url && now.script && autonomyOf(folder)) release.suspended = true;
  save(folder, release);
  return { ok: true, release: effective(folder) };
}

/**
 * Updates the single Live Website URL of a repo project (shared by Page Speed and Auto-deploy).
 * Verifies the new page before saving it whenever automatic releases would use it.
 */
export async function setUrl(name: unknown, url: unknown, io: Partial<Io> = {}): Promise<Turned> {
  const { root = projectsRoot, look = fineOutside } = io;
  const project = find(name, root);
  if (!project) return { ok: false, why: 'unknown', release: OFF };
  const folder = path.join(root, project.name);
  const not = (why: Unturned): Turned => ({ ok: false, why, release: effective(folder) });
  if (!project.repo) return not('repo');
  if (typeof url !== 'string') return not('link');
  const trimmed = url.trim();
  const to = target(trimmed);
  if (trimmed && to.kind !== 'site') return not('link');
  const page = to.kind === 'site' ? to.url : null;
  // Check the proposed page against the same grants and holds as known(). For a removal,
  // the current switch decides whether the page is still required.
  const stored = stateOf(folder);
  const active = resolveRelease(folder, page ? { ...stored, url: page } : stored).on;
  if (active && !page) return not('link');
  const operation = Symbol();
  verifying.set(folder, operation);
  try {
    if (active && page && !(await look(page))) return not('down');
    const current = find(name, root);
    if (
      verifying.get(folder) !== operation ||
      !current ||
      current.added !== project.added ||
      current.repo !== project.repo
    )
      return not('changed');
    const fresh = stateOf(folder);
    const choice = autonomyOf(folder);
    if (!active && choice && automatic(choice, 'releases')) fresh.suspended = true;
    save(folder, { ...fresh, url: page });
    return { ok: true, release: effective(folder) };
  } finally {
    if (verifying.get(folder) === operation) verifying.delete(folder);
  }
}
