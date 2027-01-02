// What the user typed and did not send yet. A screen is gone once another one opens, so this
// stands apart from the screens. It is in the memory of the page and in no file: an answer to a
// mail and the words of a draft of Signal are in it, and the app keeps no mail on the Mac.
import { useSyncExternalStore } from 'react';

const kept = new Map<string, unknown>();
const listeners = new Set<() => void>();
const listen = (heard: () => void) => {
  listeners.add(heard);
  return () => listeners.delete(heard);
};

/** The name of one form: its project, and what the form is for. */
export const spot = (project: string, ...what: (string | number)[]): string =>
  JSON.stringify([project, ...what]);

// This address belongs to a project that does not have a name yet.
export const websiteSetup = spot('', 'connect Claude Code');
export const repositorySetup = spot('', 'connect for repository');
export type RepositorySetup = { link: string; goal: string };

/**
 * What stands in a form, and how it is changed. `empty` is the form without words, and must be the
 * same value each time. A change can come after the screen of the form is gone, such as the one
 * that empties it because the app took what was sent.
 */
export function useTyped<T>(
  at: string,
  empty: T,
): [now: T, put: (next: T | ((now: T) => T)) => void] {
  const read = () => (kept.has(at) ? (kept.get(at) as T) : empty);
  const now = useSyncExternalStore(listen, read, read);
  const put = (next: T | ((now: T) => T)) => {
    const value = typeof next === 'function' ? (next as (now: T) => T)(read()) : next;
    if (value === empty) kept.delete(at);
    else kept.set(at, value);
    for (const heard of listeners) heard();
  };
  return [now, put];
}

/** Forgets what was typed in a project that is gone. A new one can get the same name. */
export function forget(project: string): void {
  for (const at of kept.keys()) if (JSON.parse(at)[0] === project) kept.delete(at);
  for (const heard of listeners) heard();
}

/** Takes what was sent out of its form. What was typed since then stays: it was not sent. */
export const without =
  <T>(sent: T, empty: T) =>
  (now: T): T =>
    now === sent ? empty : now;
