// The pictures of a website before and after a change. This file finds the built pages, says which of
// them differ, and which part of a page the owner sees. No AI is asked, and nothing here opens a
// window: the app hands in the camera, which is src/main/camera.ts.
import type { Workflow } from '../../shared/workflow';
import fs from 'node:fs';
import path from 'node:path';
import type { Pictured, Pictures } from '../../shared/board';
import type { Pair } from '../../shared/forge';
import { known as boardOf } from './board';
import { find } from './profile';
import { projectsRoot } from './project';

/** Where a page draws a picture of its own, in points from its top left. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A page as the window drew it, from its top. */
export interface Shot {
  /** Four bytes for each point, row after row. */
  pixels: Buffer;
  width: number;
  height: number;
  images: Box[];
  /** True when a stylesheet of the website itself was not there. */
  bare: boolean;
  /** True when the page asked another host for a picture, a font or a stylesheet, and got none. */
  away: boolean;
}

/** What draws a page of a folder of built files. Only the app can open a window. */
export interface Camera {
  /** Zero on success, a failed step number, or null when the page could not run. */
  run?: (site: string, flow: Workflow) => Promise<number | null>;
  /** Null when the page could not be drawn. */
  take: (site: string, page: string) => Promise<Shot | null>;
  jpeg: (pixels: Buffer, width: number, height: number) => Buffer;
}

let lent: Camera | null = null;
/** Gives the engine the camera of the app. Without it no change gets pictures. */
export const lend = (camera: Camera): void => {
  lent = camera;
};
export const lentNow = (): Camera | null => lent;

/** The most pages that a task shows, and the most that are drawn to find them. */
export const SHOWN = 4;
export const TRIED = 8;

/** The rows of a page that a picture holds: some above the first difference, and so many in all. */
const ABOVE = 120;
const SHORT = 480;
export const TALL = 1200;

/** A website with more than this is not kept. */
const FILES = 20_000;
const BYTES = 300_000_000;

/** Where the tools that build a website put it, the most telling name first. */
const PLACES = [
  '.vercel/output/static',
  'dist/client',
  'dist',
  'out',
  'build/client',
  'build',
  '_site',
] as const;

const picturesOf = (folder: string) => path.join(folder, 'pictures');
/** The folder with the pictures of a task. */
export const ofTask = (folder: string, id: number) => path.join(picturesOf(folder), `task-${id}`);
/** The website as the change of a task has it, for as long as its pictures are not taken. */
export const siteOf = (folder: string, id: number) => path.join(ofTask(folder, id), 'site');
/** The website without a change, at a commit. */
export const beforeOf = (folder: string, commit: string) =>
  path.join(picturesOf(folder), 'before', commit);

const remove = (what: string) => fs.promises.rm(what, { recursive: true, force: true });

/** The plain files under a folder, from its root, with their sizes. A link is left out. */
async function listed(root: string): Promise<Map<string, number>> {
  const all = new Map<string, number>();
  let bytes = 0;
  const read = async (dir: string): Promise<void> => {
    for (const one of await fs.promises.readdir(path.join(root, dir), { withFileTypes: true })) {
      const name = path.join(dir, one.name);
      if (one.isDirectory()) await read(name);
      if (!one.isFile()) continue;
      const { size } = await fs.promises.lstat(path.join(root, name));
      all.set(name, size);
      bytes += size;
      if (all.size > FILES || bytes > BYTES) throw new Error('The built website is too large.');
    }
  };
  await read('');
  return all;
}

/**
 * Keeps the website that a build left in a copy of the repo, and returns false when there is none.
 * The code of strangers wrote these files. So a link in them is not followed: it could name any
 * file of the user.
 */
export async function keep(repo: string, to: string): Promise<boolean> {
  const real = fs.realpathSync(repo);
  for (const place of PLACES) {
    const from = path.join(real, place);
    if (!fs.existsSync(path.join(from, 'index.html')) || fs.realpathSync(from) !== from) continue;
    const files = await listed(from);
    // Whole or not at all: a crash in between must not leave half a website under this name.
    const half = `${to}.half`;
    await remove(half);
    for (const name of files.keys()) {
      const file = path.join(half, name);
      await fs.promises.mkdir(path.dirname(file), { recursive: true });
      // On the disk of a Mac such a copy takes no room.
      await fs.promises.copyFile(path.join(from, name), file, fs.constants.COPYFILE_FICLONE);
    }
    await remove(to);
    await fs.promises.rename(half, to);
    return true;
  }
  return false;
}

/** The address of a page from its file, or null for a file that is no page of its own. */
function pageOf(file: string): string | null {
  if (!file.endsWith('.html')) return null;
  const page = `/${file.slice(0, -'.html'.length)}`.replace(/\/index$/, '/');
  // The pages for an error, and those that a tool keeps for itself.
  return /^\/(?:404|500|_[^/]*)\/?$/.test(page) ? null : page;
}

/** A page that a change adds or alters. `was` is false when it is new. */
export interface Altered {
  page: string;
  was: boolean;
  /** False when only a file that the page loads is another one, such as the styles of all pages. */
  itself: boolean;
}

/**
 * The pages that can look different, in the order in which they are drawn: first those whose own
 * text differs, and of these the ones near the front page. A tool names a file by what is in it, so
 * one changed style gives every page a new text. Such names do not count as a text of the page.
 */
export async function altered(before: string, after: string): Promise<Altered[]> {
  const [old, now] = await Promise.all([listed(before), listed(after)]);
  const read = (root: string, name: string) => fs.promises.readFile(path.join(root, name));
  const names = (all: Map<string, number>) => new Set([...all.keys()].map((n) => path.basename(n)));
  const [had, has] = [names(old), names(now)];
  const only = (name: string) => had.has(name) !== has.has(name);
  /** The files that are no page, stand in both, and are not the same. */
  const other = new Set<string>();
  for (const [name, size] of now) {
    if (name.endsWith('.html') || !old.has(name)) continue;
    const same =
      old.get(name) === size && (await read(before, name)).equals(await read(after, name));
    if (!same) other.add(path.basename(name));
  }
  const all: Altered[] = [];
  for (const name of now.keys()) {
    const page = pageOf(name);
    if (!page) continue;
    if (!old.has(name)) {
      all.push({ page, was: false, itself: true });
      continue;
    }
    const [then, text] = (await Promise.all([read(before, name), read(after, name)])).map(String);
    let loads = then !== text;
    const plain = (html = '') =>
      html.replace(/[\w.@~-]+\.[a-z\d]{2,5}\b/gi, (file) => {
        if (other.has(file)) loads = true;
        return only(file) ? '*' : file;
      });
    const itself = plain(then) !== plain(text);
    if (itself || loads) all.push({ page, was: true, itself });
  }
  const deep = ({ page }: Altered) => page.split('/').filter(Boolean).length;
  return all.sort(
    (a, b) =>
      Number(b.itself) - Number(a.itself) ||
      deep(a) - deep(b) ||
      (a.page < b.page ? -1 : Number(a.page > b.page)),
  );
}

/** The side of the squares in which two pictures are compared. */
const SQUARE = 16;
/**
 * How far the mean color of a square may be off where the page draws a picture of its own. A browser
 * makes a large picture small in one of several ways, and which one it takes is left to chance. On
 * real pages that came to 4.4 of 255, and nobody sees it. The smallest real edit came to 10.
 */
const NOISE = 7;

/** True when a square of two pages looks the same. */
function alike(then: Shot, now: Shot, left: number, top: number): boolean {
  const [right, end] = [Math.min(left + SQUARE, now.width), top + SQUARE];
  const [low, high] = [Math.min(end, then.height), Math.min(end, now.height)];
  if (low !== high) return false;
  let same = true;
  for (let row = top; row < high && same; row += 1) {
    const [from, to] = [(row * now.width + left) * 4, (row * now.width + right) * 4];
    same = then.pixels.compare(now.pixels, from, to, from, to) === 0;
  }
  if (same) return true;
  // One other letter is less than that noise, so outside such a picture every point counts.
  const drawn = [...then.images, ...now.images].some(
    (one) => one.left < right && one.right > left && one.top < high && one.bottom > top,
  );
  if (!drawn) return false;
  for (let color = 0; color < 3; color += 1) {
    let sum = 0;
    for (let row = top; row < high; row += 1) {
      for (let x = left; x < right; x += 1) {
        const at = (row * now.width + x) * 4 + color;
        sum += (then.pixels[at] ?? 0) - (now.pixels[at] ?? 0);
      }
    }
    if (Math.abs(sum) / ((high - top) * (right - left)) > NOISE) return false;
  }
  return true;
}

/** The rows of a page in which the owner sees the difference, or null when it looks the same. */
export function part(then: Shot, now: Shot): { from: number; to: number } | null {
  const both = Math.min(then.height, now.height);
  const most = Math.max(then.height, now.height);
  const same = (top: number) => {
    for (let left = 0; left < now.width; left += SQUARE) {
      if (!alike(then, now, left, top)) return false;
    }
    return true;
  };
  let first = 0;
  while (first < both && same(first)) first += SQUARE;
  if (first >= most) return null;
  let last = most;
  // Below a row that is new or gone everything moved, and nobody can say where that ends.
  if (then.height === now.height) {
    let top = Math.floor((most - 1) / SQUARE) * SQUARE;
    while (top > first && same(top)) top -= SQUARE;
    last = Math.min(most, top + SQUARE);
  }
  const from = Math.max(0, first - ABOVE);
  return { from, to: Math.min(most, Math.max(from + SHORT, Math.min(last + ABOVE, from + TALL))) };
}

/** Some rows of a page. White follows where the page ends before them, so a pair has one size. */
function cut({ pixels, width }: Shot, { from, to }: { from: number; to: number }): Buffer {
  const rows = Buffer.alloc((to - from) * width * 4, 0xff);
  pixels.copy(rows, 0, from * width * 4, to * width * 4);
  return rows;
}

const nameOf = (n: number, when: 'before' | 'after') => `${n}-${when}.jpg`;

/**
 * Takes the pictures of a change from the website without it and with it, and writes them into `to`.
 * `goes` is asked before each page, and ends the work when it is false.
 */
export async function picture(
  before: string,
  after: string,
  to: string,
  camera: Camera,
  goes: () => boolean = () => true,
): Promise<Pictures> {
  const at = new Date().toISOString();
  const all = await altered(before, after);
  const pages: Pictured[] = [];
  let tried = 0;
  let drawn = 0;
  let away = false;
  for (const { page, was } of all.slice(0, TRIED)) {
    if (pages.length === SHOWN || !goes()) break;
    tried += 1;
    const now = await camera.take(after, page);
    const then = was ? await camera.take(before, page) : null;
    if (!now || (was && then?.width !== now.width)) continue;
    // A page without its styles looks broken when the website stands in a folder of its host. The
    // change did not do that when the page was so before it.
    if (now.bare && (!then || then.bare)) continue;
    drawn += 1;
    const rows = then ? part(then, now) : { from: 0, to: Math.min(now.height, TALL) };
    if (!rows) continue;
    const n = pages.length;
    const height = rows.to - rows.from;
    const save = (shot: Shot, when: 'before' | 'after') =>
      fs.promises.writeFile(
        path.join(to, nameOf(n, when)),
        camera.jpeg(cut(shot, rows), shot.width, height),
        { mode: 0o600 },
      );
    await fs.promises.mkdir(to, { recursive: true });
    if (then) await save(then, 'before');
    await save(now, 'after');
    pages.push({ page: page.slice(0, 200), before: then !== null, width: now.width, height });
    away ||= now.away || then?.away === true;
  }
  if (pages.length) {
    const more = all.slice(tried).filter(({ itself }) => itself).length;
    return { ok: true, at, pages, more, ...(away ? { away } : {}) };
  }
  if (tried && !drawn) {
    return { ok: false, at, why: 'failed', detail: 'No page could be drawn with its styles.' };
  }
  return { ok: false, at, why: 'same', detail: null };
}

/** The pictures of a task as the page of the app shows them. Empty when they are gone. */
export function pairs(name: unknown, id: unknown, root = projectsRoot): Pair[] {
  const project = find(name, root);
  const task = project && boardOf(project.name, root).tasks.find((one) => one.id === id);
  const made = task?.forged?.ok ? task.forged.pictures : undefined;
  if (!project || !task || !made?.ok) return [];
  // The name of each file is a number that GritShip gave, and no word of the page.
  const dir = ofTask(path.join(root, project.name), task.id);
  const read = (n: number, when: 'before' | 'after') =>
    `data:image/jpeg;base64,${fs.readFileSync(path.join(dir, nameOf(n, when)), 'base64')}`;
  try {
    return made.pages.map(({ before }, n) => ({
      before: before ? read(n, 'before') : null,
      after: read(n, 'after'),
    }));
  } catch {
    return [];
  }
}

/** A website without a change is kept for so long after its last use. */
const KEPT = 7 * 24 * 60 * 60_000;

/** Removes the pictures of each task that `stays` does not name, and the old websites. */
export async function sweep(folder: string, stays: (id: number) => boolean): Promise<void> {
  const names = (dir: string) => fs.promises.readdir(dir).catch((): string[] => []);
  const all = picturesOf(folder);
  for (const name of await names(all)) {
    const id = /^task-([1-9]\d*)$/.exec(name)?.[1];
    if (id && !stays(Number(id))) await remove(path.join(all, name));
  }
  const old = path.join(all, 'before');
  for (const name of await names(old)) {
    const used = await fs.promises.stat(path.join(old, name)).catch(() => null);
    if (used && Date.now() - used.mtimeMs > KEPT) await remove(path.join(old, name));
  }
}
