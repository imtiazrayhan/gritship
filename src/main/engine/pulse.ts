import fs from 'node:fs';
import path from 'node:path';
import type { Pulse, PulseResult, SearchWeek, SearchFocus } from '../../shared/pulse';
import type { EditorialSearch } from '../../shared/beacon';
import { confirmed } from '../../shared/deployment';
import { projectType } from '../../shared/product';
import { isRecord } from './ask';
import { known as boardOf } from './board';
import { focusOf, followSearch, growing, pageChanges } from './searchFocus';
import { write } from './atomic';
import type { Vault } from './mail';
import type { Task } from '../../shared/board';
import type { Project } from '../../shared/project';
import { livePage } from './release';
import { find, load as profileOf } from './profile';
import { projectsRoot } from './project';
import {
  credential,
  daysOf,
  pacific,
  search,
  shift,
  validProperty,
  type Day,
} from './searchConsole';

interface Saved {
  focus: SearchFocus | null;
  property: string;
  sealed: string;
  goal: number | null;
  checked: string;
  attempt: string;
  days: Day[];
}

const initialFocus = (): SearchFocus => ({ candidate: null, observation: null, failed: false });

const validGoal = (n: unknown): n is number | null =>
  n === null || (typeof n === 'number' && Number.isSafeInteger(n) && n > 0);
const timestamp = (s: unknown): s is string =>
  typeof s === 'string' && new Date(s).toISOString() === s;

function load(file: string): Saved | null {
  if (!fs.existsSync(file)) return null;
  const raw: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!isRecord(raw)) throw new Error();
  const { property, sealed, goal, checked, attempt, days } = raw;
  if (
    !validProperty(property) ||
    typeof sealed !== 'string' ||
    !sealed ||
    !validGoal(goal) ||
    !timestamp(checked) ||
    !timestamp(attempt) ||
    !Array.isArray(days)
  )
    throw new Error();
  const end = shift(pacific(new Date(checked)), -1);
  return {
    property,
    sealed,
    // Older connections omitted the field. Only an explicit null keeps opportunities off.
    focus: raw.focus === null ? null : (focusOf(property, raw.focus) ?? initialFocus()),
    goal,
    checked,
    attempt,
    days: daysOf(
      days.map((day: unknown) => (isRecord(day) ? { ...day, keys: [day.date] } : null)),
      shift(end, -27),
      end,
    ),
  };
}

// Search Console omits dates. Never pull an older day forward to fill a gap.
function week(days: Day[], end: string): SearchWeek | null {
  const start = shift(end, -6);
  const rows = days.filter((d) => d.date >= start && d.date <= end);
  if (rows.length !== 7) return null;
  const clicks = rows.reduce((n, d) => n + d.clicks, 0);
  const impressions = rows.reduce((n, d) => n + d.impressions, 0);
  const weighted = rows.reduce((n, d) => n + d.position * d.impressions, 0);
  return {
    start,
    end,
    clicks,
    impressions,
    ctr: impressions ? clicks / impressions : null,
    position: impressions ? weighted / impressions : null,
  };
}

function report(saved: Saved, now: Date): Pulse {
  const { days, checked, goal, property, attempt } = saved;
  const latest = days.at(-1)?.date ?? null;
  return {
    property,
    ...(saved.focus ? { focus: saved.focus } : {}),
    goal,
    checked,
    latest,
    current: latest ? week(days, latest) : null,
    previous: latest ? week(days, shift(latest, -7)) : null,
    stale:
      !latest ||
      latest < shift(pacific(now), -5) ||
      now.getTime() - Date.parse(checked) > 48 * 3600000,
    issue:
      attempt !== checked
        ? 'Refresh failed. Showing the last successful reading. Check Google access and your connection.'
        : null,
  };
}

const busy = new Set<string>();
const failure = (error: string): PulseResult => ({ report: null, error });

export function pulse(vault: Vault, root = projectsRoot, now = () => new Date()) {
  const fileOf = (name: unknown) => {
    const project = find(name, root);
    if (!project) throw new Error();
    return path.join(root, project.name, 'pulse.json');
  };
  function known(name: unknown): PulseResult {
    try {
      const saved = load(fileOf(name));
      return { report: saved ? report(saved, now()) : null, error: null };
    } catch {
      return failure('Pulse could not read this project’s saved search data.');
    }
  }

  function change(
    name: unknown,
    action: 'goal' | 'disconnect' | 'focus',
    goal?: unknown,
  ): PulseResult {
    try {
      const file = fileOf(name);
      if (busy.has(file)) return failure('Pulse is checking Google. Try again when it finishes.');
      if (action === 'disconnect') fs.rmSync(file, { force: true });
      else if (action === 'focus') {
        const saved = load(file);
        if (!saved || typeof goal !== 'boolean') return failure('Connect Search Console first.');
        write(file, {
          ...saved,
          focus: goal ? (saved.focus ?? initialFocus()) : null,
        });
      } else {
        const saved = load(file);
        if (!saved || !validGoal(goal)) return failure('Choose a positive whole number of clicks.');
        write(file, { ...saved, goal });
      }
      return known(name);
    } catch {
      return failure('Pulse could not update this project.');
    }
  }

  async function refresh(
    name: unknown,
    connect?: { property: unknown; pick: () => Promise<string | null> },
    automatic = false,
  ): Promise<PulseResult> {
    let file: string;
    try {
      file = fileOf(name);
    } catch {
      return failure('Project unavailable.');
    }
    if (busy.has(file)) return failure('Pulse is already checking Google.');
    busy.add(file);
    try {
      const saved = load(file);
      const at = now();
      const property = connect ? connect.property : saved?.property;
      if (!connect && !saved) return known(name);
      if (!validProperty(property))
        return failure(
          'Enter the exact Search Console property, including sc-domain: or the full URL prefix.',
        );
      if (connect && saved) return failure('Disconnect the current property first.');
      if (
        automatic &&
        saved &&
        at.getTime() - Date.parse(saved.attempt) <
          (saved.attempt === saved.checked ? 24 : 1) * 3600000
      )
        return known(name);
      const folder = path.dirname(file);
      const original = fs.statSync(folder);
      const unchanged = () => {
        const current = fs.statSync(folder);
        return (
          current.ino === original.ino &&
          current.dev === original.dev &&
          load(file)?.sealed === saved?.sealed
        );
      };
      let secret: string;
      let sealed: string;
      try {
        if (connect) {
          const chosen = await connect.pick();
          if (!chosen) return known(name);
          secret = credential(chosen);
          const encrypted = await vault.seal(JSON.stringify({ property, secret }));
          if (!encrypted) return failure('Allow access to the Mac keychain before connecting.');
          sealed = encrypted.toString('base64');
        } else {
          if (!saved) throw new Error();
          sealed = saved.sealed;
          const clear: unknown = JSON.parse(await vault.unseal(Buffer.from(sealed, 'base64')));
          if (!isRecord(clear) || clear.property !== property || typeof clear.secret !== 'string')
            throw new Error();
          secret = clear.secret;
        }
      } catch {
        if (saved && unchanged()) write(file, { ...saved, attempt: at.toISOString() });
        return failure(
          'Could not open the Google service account key. Check the JSON file and Mac keychain.',
        );
      }
      if (!unchanged()) return failure('The project changed. Try again.');
      let days: Day[];
      let focus = saved ? saved.focus : initialFocus();
      try {
        const result = await search(property, secret, at);
        days = result.days;
        const end = days.at(-1)?.date;
        if (
          focus &&
          end &&
          end >= shift(pacific(at), -5) &&
          week(days, end) &&
          week(days, shift(end, -7)) &&
          unchanged()
        ) {
          try {
            const project = find(name, root);
            const live = project && livePage(project, path.dirname(file));
            focus = await followSearch(
              property,
              result.query,
              end,
              focus,
              boardOf(name, root).tasks,
              live ? new URL(live).hostname : undefined,
            );
            if (
              project?.repo &&
              live &&
              unchanged() &&
              projectType(profileOf(path.dirname(file))) === 'publishing'
            ) {
              // Keep the existing term comparison even if the extra page breakdown fails.
              focus.pages = await pageChanges(
                property,
                result.query,
                end,
                new URL(live).hostname,
              ).catch(() => []);
            }
          } catch {
            // An optional breakdown cannot erase a working site-wide reading.
            focus = { ...focus, failed: true };
          }
        }
      } catch {
        if (saved && unchanged()) write(file, { ...saved, attempt: at.toISOString() });
        return failure(
          'Could not read Search Console. Check the property, service account access, API and network.',
        );
      }
      if (!unchanged()) return failure('The project changed. Try again.');
      const checked = at.toISOString();
      write(file, {
        property,
        sealed,
        goal: saved?.goal ?? null,
        days,
        focus,
        checked,
        attempt: checked,
      });
      return known(name);
    } catch {
      return failure('Pulse could not read or save this project’s search data.');
    } finally {
      busy.delete(file);
    }
  }
  async function enable(name: unknown, on: unknown) {
    const updated = change(name, 'focus', on);
    return updated.error || !on ? updated : refresh(name);
  }
  return { known, change, refresh, enable };
}

function freshSearch(project: Project, folder: string, now: Date) {
  const saved = load(path.join(folder, 'pulse.json'));
  if (!saved?.focus || saved.focus.failed) return;
  const current = report(saved, now);
  const live = livePage(project, folder);
  if (!live || current.stale || current.issue || !current.current || !current.previous) return;
  return {
    focus: saved.focus,
    latest: current.current.end,
    host: new URL(live).hostname,
    clicks: current.current.clicks,
    goal: saved.goal,
  };
}

export function editorialSearch(
  project: Project,
  folder: string,
  tasks: Task[],
  now: Date,
): EditorialSearch {
  const search = freshSearch(project, folder, now);
  if (!search) return { changes: [], results: [] };
  const { focus, host, latest } = search;
  const changes = (focus.pages ?? []).filter(
    (row) => row.end === latest && new URL(row.page).hostname === host,
  );
  const results: EditorialSearch['results'] = [];
  for (const { kind, result, task, added, event } of focus.history ?? []) {
    if (
      kind !== 'release' ||
      !result ||
      result.end !== shift(event, 7) ||
      result.end > latest ||
      new URL(result.page).hostname !== host
    )
      continue;
    const entry = tasks.find(
      (t) =>
        t.id === task &&
        t.added === added &&
        t.key === result.key &&
        !t.outside &&
        t.agent === 'growth',
    );
    const work = entry?.forged;
    const release = work?.ok && work.released;
    if (
      !release ||
      !release.ok ||
      !confirmed(release) ||
      pacific(new Date(release.deployment!.at)) !== event ||
      new URL(release.url).hostname !== host
    )
      continue;
    results.push({
      task,
      event,
      page: result.page,
      end: result.end,
      before: result.pageBefore,
      after: result.pageAfter,
    });
  }
  return { changes, results };
}

// Only a public URL crosses into the job that reads the open web.
export function distributionPage(project: Project, folder: string, now: Date, skip: Set<string>) {
  try {
    const search = freshSearch(project, folder, now);
    if (!search) return;
    return resourceFor(search, skip);
  } catch {
    // Optional search data must never block ordinary outreach.
    return;
  }
}

function resourceFor(search: NonNullable<ReturnType<typeof freshSearch>>, skip: Set<string>) {
  const { focus, latest, host } = search;
  const seen = new Set(skip);
  for (const row of focus.pending ?? []) seen.add(row.target.page);
  const candidate = focus.candidate;
  const rows = [
    candidate?.end === latest ? candidate : null,
    ...(focus.history ?? []).map((item) => item.result),
  ];
  for (const row of rows) {
    if (!row || seen.has(row.page)) continue;
    seen.add(row.page);
    if (row.end > latest || row.end < shift(latest, -14) || !growing(row)) continue;
    const url = new URL(row.page);
    if (url.hostname === host && url.protocol === 'https:' && url.pathname !== '/') return row.page;
  }
}

// Keep URLs and private terms out of the shared plan and cross-agent prompts.
export function searchPriority(folder: string, now: Date, skip?: Set<string>) {
  if (!fs.existsSync(path.join(folder, 'pulse.json'))) return;
  try {
    const project = find(path.basename(folder), path.dirname(folder));
    if (!project) return;
    const search = freshSearch(project, folder, now);
    if (!search) return;
    const { focus, host, latest, goal, clicks } = search;
    const row = focus.candidate;
    const target =
      row &&
      row.end === latest &&
      new URL(row.page).hostname === host &&
      !focus.pending?.some((p) => p.target.key === row.key)
        ? row
        : null;
    const ready = !!skip && !!resourceFor(search, skip);
    const behind = goal !== null && clicks < goal;
    if (!target && !ready && !behind) return;
    const expand = target && growing(target);
    const pitch = ready && (!target || expand);
    const reason = behind
      ? 'Weekly search clicks are ' + clicks + ' against a goal of ' + goal + '.'
      : target
        ? 'Weekly page clicks changed from ' +
          target.pageBefore.clicks +
          ' to ' +
          target.pageAfter.clicks +
          '.'
        : 'A recent content comparison showed more clicks for the page and its search term.';
    return {
      key: target?.key,
      behind,
      lead: pitch ? ('Signal' as const) : ('Beacon' as const),
      reason:
        reason +
        ' ' +
        (pitch
          ? 'A growing page is eligible for publisher outreach.'
          : expand
            ? 'Check whether the existing answer needs an example.'
            : target
              ? 'Inspect the page for a decline in clicks or click-through rate.'
              : 'Check for gaps in search visibility.'),
    };
  } catch {
    return;
  }
}

// Beacon never gets the credential or query text. Check the project host independently of Google's property.
export function searchTarget(project: Project, folder: string, tasks: Task[], now = new Date()) {
  try {
    const search = freshSearch(project, folder, now);
    const target = search?.focus.candidate;
    if (
      !search ||
      !target ||
      search.latest !== target.end ||
      new URL(target.page).hostname !== search.host ||
      tasks.some((t) => t.key === target.key)
    )
      return;
    const previous = search.focus.history?.find(
      (item) => item.result?.page === target.page && item.result.end < target.end,
    );
    return previous?.result
      ? {
          ...target,
          previous: {
            kind: previous.kind,
            event: previous.event,
            clicks: [previous.result.pageBefore.clicks, previous.result.pageAfter.clicks],
          },
        }
      : target;
  } catch {
    return;
  }
}
