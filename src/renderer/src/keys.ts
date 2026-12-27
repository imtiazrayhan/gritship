// What the keys of the app do: ⌘K, ⌘N, ⌘1 to ⌘5 and the one for the preferences. Pure, so it can
// be tested without a window.
import type { Project } from '../../shared/project';
import { hashOf, to, type Place } from './route';

/** What of a key press counts here. */
export type Press = Pick<
  KeyboardEvent,
  'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'
>;

/** The key that is pressed with ⌘, as the shortcuts name it, or null. */
function named({ key, code, metaKey, ctrlKey, altKey, shiftKey }: Press): string | null {
  // Not with Control: in a field of a Mac app, Control and K delete to the end of the line.
  if (!metaKey || ctrlKey || altKey) return null;
  const typed = key.toLowerCase();
  // What the key types comes before its place: on a Dvorak keyboard, T stands where K is on others.
  if (/^[a-z\d,]$/.test(typed)) return typed;
  if (shiftKey) return null;
  // A French keyboard types a digit only with Shift.
  const digit = /^Digit(\d)$/.exec(code)?.[1];
  if (digit) return digit;
  // A keyboard of another script, such as Greek, has no Latin letter to go by.
  if (!/^[^\0-\x7f]$/u.test(typed)) return null;
  if (code === 'Comma') return ',';
  return /^Key([A-Z])$/.exec(code)?.[1]?.toLowerCase() ?? null;
}

const PLACES: Partial<Record<string, Place>> = {
  n: { on: 'new-task' },
  1: { on: 'overview' },
  2: { on: 'tasks', tab: 'open' },
  3: { on: 'changes' },
  4: { on: 'drafts', tab: 'waiting', id: null },
  5: { on: 'activity', who: null },
};

/**
 * What a key press asks for: "palette", the address of a screen, or null for a key that is not one
 * of the app. `typing` is true in a field: only the keys that lead out of any place
 * count there. `project` is the one that is open.
 */
export function meant(
  press: Press,
  typing: boolean,
  project: Pick<Project, 'name' | 'repo'> | null,
): string | null {
  const key = named(press);
  if (key === 'k') return 'palette';
  if (key === ',') return hashOf({ at: 'preferences' });
  const place = key && PLACES[key];
  if (!place || typing || !project) return null;
  // A website without a repo has no screen of changes.
  if (place.on === 'changes' && !project.repo) return null;
  return to(project.name, place);
}
