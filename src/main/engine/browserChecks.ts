import fs from 'node:fs';
import path from 'node:path';
import type { BrowserChecks, Journey, Run } from '../../shared/journey';
import type { Task } from '../../shared/board';
import { write } from './atomic';
import { known as board } from './board';
import { fileOf, historyOf, publicPage } from './journey';
import { find } from './profile';
import { projectsRoot } from './project';
import { livePage } from './release';

const hour = 3600000;
export function releasedSince(tasks: Task[], url: string, since: number, now: number) {
  let id: number | undefined;
  for (const task of tasks) {
    const release = task.forged?.ok && task.forged.released;
    if (!release || !release.ok || release.url !== url || release.test !== 'held' || release.undo)
      continue;
    const end = release.trial?.end;
    if (release.trial && (!end?.ran || !end.steps.length || end.steps.some((s) => !s.ok))) continue;
    const at = Date.parse(release.at);
    if (at > since && at <= now) {
      since = at;
      id = task.id;
    }
  }
  return id;
}

export function browserChecks(
  browse: (url: string) => Promise<Journey>,
  root = projectsRoot,
  now = Date.now,
) {
  const active = new Map<string, Promise<void>>();
  const locate = (name: unknown) => {
    const project = find(name, root);
    if (!project) return;
    const folder = path.join(root, project.name);
    const url = livePage(project, folder);
    const stat = fs.lstatSync(folder);
    if (!stat.isDirectory()) return;
    return { folder, url: publicPage(url) ? url : null, repo: !!project.repo, inode: stat.ino };
  };
  const missing = { available: false, enabled: false, busy: false };
  function known(name: unknown): BrowserChecks {
    try {
      const place = locate(name);
      if (place)
        return {
          ...historyOf(place.folder, place.url),
          available: !!place.url,
          busy: active.has(place.folder),
        };
    } catch {
      return { ...missing, error: 'Could not read browser checks.' };
    }
    return missing;
  }
  function turn(name: unknown, on: unknown): BrowserChecks {
    try {
      const place = locate(name);
      if (place && typeof on === 'boolean' && known(name).enabled !== on) {
        active.delete(place.folder);
        write(fileOf(place.folder), { enabled: on });
      }
      return known(name);
    } catch {
      return { ...known(name), error: 'Could not save browser settings.' };
    }
  }
  async function run(name: unknown, force: boolean): Promise<BrowserChecks> {
    try {
      const place = locate(name);
      if (!place?.url) return known(name);
      const { folder, url, inode } = place;
      const { enabled, latest } = historyOf(folder, url);
      if (!enabled) return known(name);
      const running = active.get(folder);
      if (running) {
        await running;
        return known(name);
      }
      const start = now();
      const since = latest ? Date.parse(latest.at) : 0;
      const afterRelease = place.repo
        ? releasedSince(board(name, root).tasks, url, Math.max(since, start - 7 * 24 * hour), start)
        : undefined;
      const complete = latest?.result.home.ok && (latest.result.next?.visit.ok ?? true);
      if (
        !force &&
        !afterRelease &&
        latest &&
        start >= since &&
        start - since < (complete ? 24 : 1) * hour
      )
        return known(name);
      // A disabled or replaced project must never inherit a queued result.
      const current = () => {
        const at = locate(name);
        return (
          at?.folder === folder &&
          at.inode === inode &&
          at.url === url &&
          historyOf(folder, url).enabled &&
          active.get(folder) === job
        );
      };
      const job: Promise<void> = Promise.resolve()
        .then(async () => {
          if (!current()) return;
          const result = await browse(url).catch((): Journey => ({
            home: { ok: false, why: 'unavailable' },
          }));
          if (!current()) return;
          const next: Run = {
            at: new Date(start).toISOString(),
            result,
            ...(afterRelease && { afterRelease }),
          };
          write(fileOf(folder), { enabled: true, url, latest: next, previous: latest });
        })
        .finally(() => {
          if (active.get(folder) === job) active.delete(folder);
        });
      active.set(folder, job);
      await job;
      return known(name);
    } catch {
      return { ...known(name), error: 'Could not complete the browser check.' };
    }
  }
  return {
    known,
    turn,
    run: (name: unknown) => run(name, true),
    scheduled: (name: unknown) => run(name, false),
  };
}
