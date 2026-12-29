// Projects: the products that the agents work on. A project is a folder in
// ~/.gritship/projects. It holds a project.json and, for a code project, a clone of the repo. The clone belongs to the
// agents: it is never the folder that the user works in.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Added, Project, Refusal } from '../../shared/project';
import { isRecord, not as no } from './ask';
import { write } from './atomic';
import { full } from './disk';
import { stopScope } from './exec';
import { git, hooksOf, inClone, withCloneLock } from './git';
import { innerName, visit, type Asking } from './outer';
import { redact } from './redact';

/**
 * Not ~/GritShip: a Mac does not tell capital letters apart, so that is ~/gritship, where the
 * code of this app may well be. And not in ~/Library or ~/.config: agy may not read there, and
 * a job has to read its folder.
 */
export const projectsRoot = path.join(os.homedir(), '.gritship', 'projects');

/** A folder as the screen shows it, with ~ for the home folder. */
export function shown(folder: string, home = os.homedir()): string {
  return folder.startsWith(home + path.sep) ? '~' + folder.slice(home.length) : folder;
}

/** What a link names. */
export type Target =
  | { kind: 'repo'; owner: string; repo: string; ssh: boolean }
  | { kind: 'site'; url: string; host: string; name: string }
  | { kind: 'none'; why: 'link' | 'account' | 'host' };

/** Hosts whose links are repos that GritShip cannot work with yet. */
const OTHER_HOSTS = ['gitlab.com', 'bitbucket.org'];

const none = (why: 'link' | 'account' | 'host'): Target => ({ kind: 'none', why });

/** These names become a folder and part of a command, so only GitHub's own letters pass. */
function repoTarget(owner: string, name: string, ssh: boolean): Target {
  const repo = name.replace(/\.git$/i, '');
  if (!/^[a-z\d](?:[a-z\d-]{0,38})$/i.test(owner)) return none('link');
  if (!/^[\w.-]{1,100}$/.test(repo) || repo === '.' || repo === '..') return none('link');
  return { kind: 'repo', owner, repo, ssh };
}

const MAX_LINK_LENGTH = 2000;

/** Reads what the user typed or pasted. Nothing is fetched. */
export function target(link: unknown): Target {
  if (typeof link !== 'string') return none('link');
  const text = link.trim();
  if (!text || text.length > MAX_LINK_LENGTH || /\s/.test(text)) return none('link');

  const ssh = text.match(/^(?:ssh:\/\/)?git@github\.com[:/]([^/]+)\/([^/]+?)\/?$/i);
  if (ssh?.[1] && ssh[2]) return repoTarget(ssh[1], ssh[2], true);

  let url: URL;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return none('link');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return none('link');
  // A sign-in in a link would be written to a file and shown on the screen.
  if (url.username || url.password) return none('link');

  const host = url.hostname.replace(/^www\./, '');
  if (host === 'github.com') {
    const [owner, repo] = url.pathname.split('/').filter(Boolean);
    return owner && repo ? repoTarget(owner, repo, false) : none('account');
  }
  if (OTHER_HOSTS.includes(host)) return none('host');
  // A website on the internet has a name with a dot in it. A number or a bare word is a
  // machine on the user's own network.
  if (net.isIP(host) || host.startsWith('[') || !/^[a-z\d-]+(\.[a-z\d-]+)+$/.test(host)) {
    return none('link');
  }
  const address = `${url.protocol}//${url.host}${url.pathname}`;
  if (address.length > MAX_LINK_LENGTH) return none('link');
  return {
    kind: 'site',
    url: address,
    host,
    // A colon in a folder's name shows as a slash in the Finder.
    name: url.port ? `${host}-${url.port}` : host,
  };
}

/** The projects on this Mac. A folder whose project.json cannot be trusted is left out. */
export function list(root = projectsRoot): Project[] {
  let names: string[];
  try {
    names = fs.readdirSync(root);
  } catch {
    // No project was added yet.
    return [];
  }
  const projects: Project[] = [];
  for (const name of names.sort()) {
    // A name with a dot in front is a project that is still being added.
    if (name.startsWith('.')) continue;
    let saved: unknown;
    try {
      saved = JSON.parse(fs.readFileSync(path.join(root, name, 'project.json'), 'utf8'));
    } catch {
      continue;
    }
    if (!isRecord(saved)) continue;
    // The file can be changed by hand, so it is read like a link from the page: an address
    // counts only in the form that this app writes.
    const repo = repoAddress(target(saved['repo']));
    const site = target(saved['site']);
    const added = saved['added'];
    const project: Project = {
      name,
      folder: shown(path.join(root, name)),
      repo: repo === saved['repo'] ? repo : null,
      site: site.kind === 'site' && site.url === saved['site'] ? site.url : null,
      ...(typeof added === 'string' && !Number.isNaN(Date.parse(added)) ? { added } : {}),
    };
    if (project.repo || project.site) projects.push(project);
  }
  return projects;
}

const repoAddress = (to: Target) =>
  to.kind === 'repo' && !to.ssh ? `https://github.com/${to.owner}/${to.repo}` : null;

/** The last thing a program said, short enough for the screen. */
const lastLine = (said: string) =>
  redact(said).trim().split('\n').at(-1)?.trim().slice(0, 200) || null;

/**
 * Why git could not open a repo, from git's own words. GitHub says "not found" for a private
 * repo too, so a wrong link and a missing sign-in cannot be told apart.
 */
export function gitRefusal(said: string, timedOut = false): Refusal {
  const closed =
    /repository not found|authentication failed|could not read username|permission denied|host key verification failed/i;
  if (closed.test(said)) return 'access';
  const unreachable =
    /could not resolve host|failed to connect|network is unreachable|no route to host|timed out|connection refused|connection reset/i;
  if (timedOut || unreachable.test(said)) return 'offline';
  // Git ends with this when the other side closed the door, and also when there is no network.
  // That is why it is read last.
  if (/could not read from remote repository|does not appear to be a git repository/i.test(said)) {
    return 'access';
  }
  return 'failed';
}

/** A link with `git@` is tried over SSH first. The Mac may be signed in to GitHub either way. */
export function githubRemotes(owner: string, repo: string, ssh: boolean): string[] {
  const https = `https://github.com/${owner}/${repo}.git`;
  const overSsh = `git@github.com:${owner}/${repo}.git`;
  return ssh ? [overSsh, https] : [https, overSsh];
}

/**
 * True when a website answers. A refusal is an answer too: it shows that the site is there. A
 * machine in the network of this Mac is no website, whatever its name is.
 */
export async function answers(
  url: string,
  timeout = 15_000,
  known?: Asking['known'],
): Promise<boolean> {
  try {
    await visit(url, { timeout, known });
    return true;
  } catch {
    return false;
  }
}

export interface Io {
  /** The folder that holds the projects. */
  root: string;
  /** The addresses to try for a GitHub repo, in order. */
  remotes: (owner: string, repo: string, ssh: boolean) => string[];
  /** True when the website answers. */
  reach: (url: string) => Promise<boolean>;
  /** Puts into the folder of a new project what else has to be there from its first moment. */
  prepare: (folder: string, project: Pick<Project, 'repo' | 'site'>) => void | Promise<void>;
  /** True while too little is free on the disk for a clone. */
  full: () => Promise<boolean>;
}

/**
 * What git said went wrong. Git names the fault in a line that begins with `fatal`, and may
 * print advice after it, so that line counts before the last one.
 */
export const fault = (said: string) =>
  redact(said)
    .split('\n')
    .map((line) => line.trim())
    .find((line) => /^(fatal|error):/.test(line))
    ?.slice(0, 200) ?? lastLine(said);

/** The newest commit of a repo, or what git said when it could not be fetched. */
export type Newest = { ok: true; commit: string } | { ok: false; why: string };

/**
 * Fetches the state that the repo of a clone has on GitHub now, whatever branch is the main one
 * there, and names its commit. The folder of the clone stays as it is. The caller holds the lock of
 * the clone: another fetch between the two steps takes away what this one is to name.
 */
export async function newest(clone: string): Promise<Newest> {
  const fetched = await inClone(clone, ['fetch', '--quiet', 'origin', 'HEAD'], 300_000);
  if (fetched.code !== 0) {
    const why =
      fetched.code === 124
        ? 'GitHub gave no answer in time.'
        : (fault(fetched.err) ?? 'git could not fetch the repo.');
    return { ok: false, why };
  }
  const named = await inClone(clone, ['rev-parse', '--verify', 'FETCH_HEAD^{commit}'], 30_000);
  const commit = named.out.trim();
  return named.code === 0 && /^[\da-f]{40,64}$/.test(commit)
    ? { ok: true, commit }
    : { ok: false, why: fault(named.err) ?? 'git could not name the state that it fetched.' };
}

/**
 * Brings a clone to the state that its repo has on GitHub now. Returns null when that worked,
 * and otherwise what git said.
 *
 * The clone belongs to the agents, so nothing of worth is lost when it is set to a new state.
 * Its own settings are trusted: git wrote them when the app cloned it. The caller holds the lock of
 * the clone.
 */
async function renew(clone: string): Promise<string | null> {
  const got = await newest(clone);
  if (!got.ok) return got.why;
  const set = () => inClone(clone, ['reset', '--quiet', '--hard', got.commit], SET);
  let did = await set();
  // git that is ended while it sets the files leaves its lock in the clone: a stop, the time
  // limit and a quit of the app all end it that way. Each later git then ends on that file.
  if (did.code !== 0 && unlocked(path.join(clone, '.git', 'index.lock'))) did = await set();
  if (did.code !== 0) return fault(did.err) ?? 'git could not set the clone to the new state.';
  // Such a git also leaves files that it wrote and did not list yet, and the agents would read
  // them as files of the repo. One that cannot be removed now is no reason to read nothing.
  await inClone(clone, ['clean', '--quiet', '-ffdx'], SET);
  return null;
}

/** The longest that git may take to set the files of a clone. */
const SET = 120_000;

/**
 * Removes the lock of a clone when no git can hold it any more. True when it did. Only one git
 * at a time sets the files of a clone, and it is ended at the limit. So a lock that was written
 * well before that is of a git that is gone. A newer one stays: that git may still run.
 */
function unlocked(lock: string): boolean {
  try {
    if (Date.now() - fs.statSync(lock).mtimeMs < SET + 30_000) return false;
    fs.rmSync(lock);
    return true;
  } catch {
    // No such file: git failed on something else.
    return false;
  }
}

/** The clones that are being brought to the state of their repos now. */
const renewing = new Map<string, Promise<string | null>>();

/**
 * Brings a clone to the state that its repo has on GitHub now, as `renew` does. Several agents
 * read the same clone, and git lets only one program at a time set its files. So a second
 * request for a clone gets the one that is going on, and what Forge or Beacon does in the clone
 * is done first.
 */
export function refresh(clone: string): Promise<string | null> {
  let going = renewing.get(clone);
  if (!going) {
    going = withCloneLock(clone, () => renew(clone)).finally(() => renewing.delete(clone));
    renewing.set(clone, going);
  }
  return going;
}

/** Puts what a project needs into its folder. Returns the reason when it could not. */
type Fill = (draft: string) => Promise<Added | null>;

/** A project is written in a folder with a dot in front and gets its name when it is whole. */
async function save(
  { root, prepare }: Io,
  name: string,
  project: Pick<Project, 'repo' | 'site'>,
  fill?: Fill,
): Promise<Added> {
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const draft = fs.mkdtempSync(path.join(root, '.adding-'));
  try {
    const failed = await fill?.(draft);
    if (failed) return failed;
    const saved = { ...project, added: new Date().toISOString() };
    write(path.join(draft, 'project.json'), saved);
    await prepare(draft, project);
    fs.renameSync(draft, path.join(root, name));
    return { ok: true, project: { name, folder: shown(path.join(root, name)), ...saved } };
  } finally {
    // Gone already when the project got its name.
    fs.rmSync(draft, { recursive: true, force: true });
  }
}

function folderOwner(root: string, projects: Project[], candidate: string) {
  return projects.find((known) => {
    if (known.name === candidate) return true;
    if (known.name.toLowerCase() !== candidate) return false;
    // On a case-sensitive disk, Thing and thing can be different folders.
    const saved = fs.statSync(path.join(root, known.name), { bigint: true });
    const occupied = fs.statSync(path.join(root, candidate), { bigint: true });
    return saved.dev === occupied.dev && saved.ino === occupied.ino;
  });
}

async function addRepo(to: Extract<Target, { kind: 'repo' }>, io: Io): Promise<Added> {
  const { root, remotes, full } = io;
  const address = `https://github.com/${to.owner}/${to.repo}`;
  // GitHub does not tell capital letters apart, and neither does the Mac's disk.
  const projects = list(root);
  const same = projects.find((known) => known.repo?.toLowerCase() === address.toLowerCase());
  if (same) return no('exists', same.name);
  const short = to.repo.toLowerCase();
  const candidates = [short, `${to.owner.toLowerCase()}-${short}`];
  const name = candidates.find(
    (free) => !free.startsWith('.') && !fs.existsSync(path.join(root, free)),
  );
  if (!name) {
    for (const candidate of candidates) {
      const owner = folderOwner(root, projects, candidate);
      if (owner) return no('shared-folder', owner.name);
    }
    return no('taken', shown(path.join(root, short)));
  }
  // git would fill the disk up and then fail, and every program of the Mac needs some of it.
  if (await full()) return no('space');

  let remote: string | null = null;
  let said = '';
  let timedOut = false;
  for (const candidate of remotes(to.owner, to.repo, to.ssh)) {
    const seen = await git(['ls-remote', '--heads', candidate], 30_000);
    if (seen.code === 0) {
      remote = candidate;
      break;
    }
    said += seen.err + '\n';
    timedOut ||= seen.code === 124;
  }
  if (!remote) {
    const why = gitRefusal(said, timedOut);
    return no(why, why === 'failed' ? fault(said) : null);
  }
  return save(io, name, { repo: address, site: null }, async (draft) => {
    const clone = path.join(draft, 'repo');
    const cloned = await git(['clone', '--quiet', remote, clone], 600_000, {
      hooks: hooksOf(clone),
    });
    if (cloned.code === 0) return null;
    const why = gitRefusal(cloned.err, cloned.code === 124);
    return no(why, why === 'failed' ? fault(cloned.err) : null);
  });
}

async function addSite(to: Extract<Target, { kind: 'site' }>, io: Io): Promise<Added> {
  const { root, reach } = io;
  const projects = list(root);
  const same = projects.find((known) => known.site === to.url);
  if (same) return no('exists', same.name);
  const folder = path.join(root, to.name);
  if (fs.existsSync(folder)) {
    const owner = folderOwner(root, projects, to.name);
    if (owner) return no('shared-folder', owner.name);
    return no('taken', shown(folder));
  }
  if (!(await reach(to.url))) return no('silent', to.host);
  return save(io, to.name, { repo: null, site: to.url });
}

let adding = false;

/**
 * Makes a project from a link to a GitHub repo or to a website. A repo is cloned with the git
 * sign-in that the Mac already has. The app asks for no sign-in to GitHub and keeps none.
 */
export async function add(link: unknown, io: Partial<Io> = {}): Promise<Added> {
  const to = target(link);
  if (to.kind === 'none') return no(to.why);
  // Asked here and not in `target`: a project that was added before this rule stays in the list.
  if (to.kind === 'site' && innerName(to.host)) return no('link');
  // Two projects at once could want the same name.
  if (adding) return no('busy');
  adding = true;
  const at: Io = {
    root: projectsRoot,
    remotes: githubRemotes,
    reach: answers,
    prepare: () => {},
    full,
    ...io,
  };
  try {
    return await (to.kind === 'repo' ? addRepo(to, at) : addSite(to, at));
  } catch (error) {
    return no('failed', lastLine(error instanceof Error ? error.message : String(error)));
  } finally {
    adding = false;
  }
}

/** The longest that a removal waits for the programs of the project: they are ended by force before that. */
const ENDS = 5_000;

/**
 * Removes the folder of a project that `list` gives, so that no other path is ever deleted.
 *
 * The folder gets another name first, in one step. From then on no agent finds the project, so
 * none begins anything there. A program that is told to end has a moment for it and can still write
 * then, so what is left is deleted when the last one is gone.
 */
export async function remove(
  name: unknown,
  root = projectsRoot,
): Promise<{ ok: true } | { ok: false; why: string }> {
  if (typeof name !== 'string' || !name) return { ok: false, why: 'No project named.' };
  const project = list(root).find((one) => one.name === name);
  if (!project) return { ok: false, why: 'This project is not in GritShip any more.' };
  const resolvedRoot = path.resolve(root);
  const folder = path.resolve(resolvedRoot, project.name);
  if (path.dirname(folder) !== resolvedRoot) {
    return { ok: false, why: 'Invalid project folder.' };
  }
  let gone: string;
  try {
    // An empty folder, whose place the project takes. When the app is ended in between, `sweep`
    // knows it by its name.
    gone = fs.mkdtempSync(path.join(resolvedRoot, '.removed-'));
    fs.renameSync(folder, gone);
  } catch (error) {
    return { ok: false, why: error instanceof Error ? error.message : String(error) };
  }
  // The user can add the same project again in this time. It has the same name, and is left alone.
  const again = () => fs.existsSync(path.join(folder, 'project.json'));
  const until = Date.now() + ENDS;
  while (!again() && stopScope(project.name) && Date.now() < until) {
    await new Promise((done) => setTimeout(done, 50));
  }
  // What cannot be deleted is no project any more, and stands in the way of none.
  const drop = (at: string) =>
    fs.promises.rm(at, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  await drop(gone);
  if (!again()) await drop(folder);
  return { ok: true };
}
