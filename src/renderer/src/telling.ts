// What the page says about the log, about a run, and about when something was. Words only, so they
// can be tested without a window. The days are those of this Mac.
import type { Entry, Finder } from '../../shared/activity';
import type { Unrun } from '../../shared/board';
import type { Forge } from '../../shared/forge';
import type { End, Round, Saving } from '../../shared/helm';
import { reason as beacons } from './beaconing';
import { dayOf, filed, written, type Run } from './counting';
import type { Facts } from './desk';
import { currentLocale } from './locale';
import { called, reason as owns } from './owning';
import { nameOf } from './Parts';
import { clock, count, reason as radars, weekday } from './planning';
import type { Place } from './route';
import { count as drafts, reason as signals } from './signaling';
import { answers } from './steering';

/** The days between a moment and now. A moment of today and one to come have none. */
const ago = (at: string, now: Date) =>
  // A day on which the clocks change has 23 or 25 hours.
  Math.max(0, Math.round((dayOf(now) - dayOf(at)) / 86_400_000));

/** True for a moment of today, which a column names by its clock. */
export const isToday = (at: string, now = new Date()): boolean => ago(at, now) === 0;

const dated = (at: string, now: Date, more: Intl.DateTimeFormatOptions = {}) => {
  const date = new Date(at);
  const year = date.getFullYear() === now.getFullYear() ? undefined : 'numeric';
  return new Intl.DateTimeFormat(currentLocale(), { day: 'numeric', month: 'long', year, ...more })
    .format(date)
    .replace(',', '');
};

/** When something was, for a column: the clock today, then the day, then the date. */
export function when(at: string, now = new Date()): string {
  const days = ago(at, now);
  if (days === 0) return clock(at);
  if (days === 1) return 'Yesterday';
  return days < 7
    ? new Intl.DateTimeFormat(currentLocale(), { weekday: 'long' }).format(new Date(at))
    : dated(at, now);
}

/** The day of a moment, as the title of what happened on it. */
export const day = (at: string, now = new Date()): string =>
  isToday(at, now) ? 'Today' : dated(at, now, { weekday: 'long' });

/** When Helm looks next. `looks` is null while it does not look by itself. */
export function soon(looks: string | null, now = new Date()): string {
  if (!looks) return 'Off';
  const minutes = Math.ceil((Date.parse(looks) - now.getTime()) / 60_000);
  if (minutes < 1) return 'Soon';
  return minutes === 1 ? 'In 1 minute' : `In ${minutes} minutes`;
}

/** When a weekly limit starts again, for a narrow place: the clock today, or the day of the week. */
export const again = (at: string, now = new Date()): string =>
  dayOf(at) === dayOf(now) ? clock(at) : weekday(at);

/** When Helm goes on after a weekly limit started again, beside the name of its next look. */
export function back({ until }: Saving, now = new Date()): string {
  if (!until) return 'Later';
  return dayOf(until) === dayOf(now) ? `At ${again(until, now)}` : again(until, now);
}

/** What a run came to, for a column. */
export function result({ did, ran }: Run): string {
  if (!ran.ok) return 'Failed';
  const what = did === 'ran' ? 'task' : 'draft';
  if (ran.added === 0) return did === 'ran' ? 'Nothing' : 'Nobody';
  return ran.added === 1 ? `1 ${what}` : `${ran.added} ${what}s`;
}

/** Why a run that files tasks added none, in the words of its agent. */
export const unrun = (who: Finder, why: Unrun, detail: string | null): string =>
  (typeof who === 'object' ? owns : who === 'beacon' ? beacons : radars)(why, detail);

/** What a run found, in the words of the AI that did it, or why it failed. */
export function found(run: Run): string {
  if (run.ran.ok) return run.ran.summary;
  if (run.did === 'sought') return signals(run.ran.why, run.ran.detail);
  return unrun(run.who, run.ran.why, run.ran.detail);
}

/** What goes on while Forge works. */
const STEPS: Record<NonNullable<Forge['step']>, string> = {
  sources: 'An AI is looking for sources on the web.',
  code: 'An AI is changing the code.',
  checks: 'The checks are running.',
  fix: 'An AI is correcting the change.',
  read: 'A second model is reading the change.',
  push: 'The branch is on its way to GitHub.',
  release: 'GritShip is releasing it and watching the live page.',
  trial: 'Your script is testing the live site.',
  open: 'The pull request is being made.',
  pictures: 'GritShip is taking the pictures of the change.',
};

/** What goes on while Beacon works on a content task. */
const BEACON_STEPS: Record<NonNullable<Forge['step']>, string> = {
  ...STEPS,
  code: 'An AI is writing the content.',
};

/** How the work of Forge ended, where the end alone says it. */
const ENDS: Record<Exclude<End, 'waits' | 'pushed' | 'unreleased'>, string> = {
  released: 'Released the change.',
  broke: 'Released the change. Then the live page stopped answering.',
  failing: 'Released the change. Then your script failed.',
  blocked: 'Left the code as it is.',
  empty: 'Changed no file.',
  unsafe: 'The change was not safe, so GritShip removed it.',
  later: 'No AI could do the work.',
  failed: 'Could not finish the work.',
};

/**
 * One line of the log: what it says, and what it opens. It names no task, because `place` does.
 * `place` is null for a line that has nothing to open.
 */
export function line(
  entry: Entry,
  { board, helm, forge, beacon, signal, log }: Facts,
  now = new Date(),
): { text: string; place: Place | null } {
  if (entry.did === 'decided') return { text: entry.what, place: { on: 'pulls' } };
  if (entry.did === 'note')
    return { text: `Note to ${nameOf(entry.to)} — ${entry.text}`, place: null };
  if (entry.did === 'ran' || entry.did === 'sought') {
    if (!entry.ran.ok) return { text: 'The run failed.', place: null };
    const { added } = entry.ran;
    if (entry.did === 'ran') {
      if (!added) return { text: 'Found nothing new that is worth a task.', place: null };
      const [one] = filed(board?.tasks ?? [], entry);
      return {
        text: `Added ${result(entry)}.`,
        place: added === 1 && one ? { on: 'task', id: one.id } : { on: 'tasks', tab: 'open' },
      };
    }
    if (!added) return { text: 'Found nobody new who is worth an email.', place: null };
    const [one] = written(signal?.drafts ?? [], entry);
    return {
      text: `Wrote ${result(entry)}.`,
      place:
        added === 1 && one
          ? { on: 'drafts', tab: one.closed?.as ?? 'waiting', id: one.id }
          : { on: 'drafts', tab: 'waiting', id: null },
    };
  }

  const text = (() => {
    switch (entry.did) {
      case 'began': {
        const newest = log?.find((one) => one.did === 'began' && one.who === entry.who);
        const active = entry.who === 'beacon' ? beacon?.work : forge;
        const goes = active?.task === entry.task && newest?.at === entry.at && active.step;
        const steps = entry.who === 'beacon' ? BEACON_STEPS : STEPS;
        return goes ? `Started the work. ${steps[goes]}` : 'Started the work.';
      }
      case 'ended': {
        const { end, failed, pull } = entry;
        if (end === 'waits') {
          return failed
            ? `Stopped after the check "${failed}" failed.`
            : entry.who === 'beacon'
              ? 'Changed the content. It waits for you.'
              : 'Changed the code. It waits for you.';
        }
        if (end !== 'pushed' && end !== 'unreleased') {
          if (end === 'blocked' && entry.who === 'beacon') return 'Left the files as they are.';
          return ENDS[end];
        }
        const pushed = pull
          ? `Pushed the branch and opened pull request ${pull}.`
          : 'Pushed the branch.';
        return end === 'pushed' ? pushed : `${pushed} It was not released.`;
      }
      case 'answered':
        if (entry.asks) return 'Asked you a question.';
        return entry.changed ? 'Answered you and changed the task.' : 'Answered you.';
      case 'gave': {
        const to = entry.to === 'beacon' ? 'Beacon' : 'Forge';
        if (!helm) return `Gave ${to} a task.`;
        return `Gave ${to} a task (${entry.nth} ${ago(entry.at, now) ? 'that day' : 'today'}).`;
      }
    }
  })();
  return { text, place: { on: 'task', id: entry.task } };
}

/**
 * Tasks by their numbers: "task 9", "tasks 9 and 12", "tasks 9, 12 and 14". Of more than `most`
 * the last ones are only counted.
 */
export function numbered(ids: readonly number[], most = Infinity): string {
  const all = [...ids].sort((a, b) => a - b).map(String);
  if (all.length === 1) return `task ${all[0]}`;
  const named =
    all.length > most ? [...all.slice(0, most - 1), `${all.length - most + 1} more`] : all;
  return `tasks ${named.slice(0, -1).join(', ')} and ${named.at(-1)}`;
}

/** What Helm did in one round, in a line. `told` in steering.ts says it in full. */
export function gist(round: Round, log: readonly Entry[] | null): string {
  const { heard, radar, beacon, signal, agents, forge, content } = round;
  const said: string[] = [];
  if (heard?.ok) {
    const under = answers(round, log);
    if (!under) said.push(`Answered you on ${count(heard.settled)}.`);
    else {
      const [asked, told] = [true, false].map((asks) =>
        under.filter((one) => one.asks === asks).map((one) => one.task),
      ) as [number[], number[]];
      if (asked.length) said.push(`Asked you a question on ${numbered(asked)}.`);
      if (told.length) said.push(`Answered you on ${numbered(told)}.`);
    }
    if (heard.added) said.push(`Added ${count(heard.added)} by a split.`);
  } else if (heard) said.push('Could not deal with what you wrote.');

  const run = (name: string, ran: { ok: false } | { ok: true; added: number }, some = count) =>
    said.push(
      ran.ok
        ? `Started ${name}, which added ${some(ran.added)}.`
        : `Started ${name}, and the run failed.`,
    );
  if (radar) run('Radar', radar);
  if (beacon) run('Beacon', beacon);
  if (signal) run('Signal', signal, drafts);
  for (const { name, ran } of agents) run(called(name), ran);
  if (forge) {
    said.push(
      forge.ok ? `Gave Forge task ${forge.task}.` : `Forge did not begin on task ${forge.task}.`,
    );
  }
  if (content) {
    said.push(
      content.ok
        ? `Gave Beacon task ${content.task}.`
        : `Beacon did not begin on task ${content.task}.`,
    );
  }
  return said.join(' ');
}
