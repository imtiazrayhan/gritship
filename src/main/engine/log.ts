// The activity log of a project: the file activity.json in its folder. This file only writes and
// reads it. What the lines mean is in activity.ts, which asks every agent for its record. The
// agents write here, so this file asks none of them.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Logged } from '../../shared/activity';
import { isRecord } from './ask';

/**
 * The lines that are kept of one agent, and of all together. Each agent has its own number, so
 * that the many lines of Forge do not push out the runs of Beacon, which come once a week. The
 * other one holds for the agents that the owner added and removed.
 */
export const EACH = 100;
export const ALL = 500;

const fileOf = (folder: string) => path.join(folder, 'activity.json');

/**
 * The agent of a line, as a name that no other agent has. An agent of the owner can be renamed. The
 * line can hold anything here, and one that has no name must not keep the next line out.
 */
export const doerOf = (who: unknown): string =>
  typeof who === 'string' ? who : `own ${JSON.stringify(isRecord(who) ? who['id'] : who)}`;

/** The newest lines first, and no more of them than are kept. Lines of the same moment keep their order. */
export function kept<T extends { at: string; who: unknown }>(lines: readonly T[]): T[] {
  const seen = new Map<string, number>();
  return [...lines]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .filter(({ who }) => {
      const doer = doerOf(who);
      const count = (seen.get(doer) ?? 0) + 1;
      seen.set(doer, count);
      return count <= EACH;
    })
    .slice(0, ALL);
}

/** What a line must have to be kept as it is: this app may not know every kind that a newer one writes. */
const isLine = (value: unknown): value is { at: string; who: unknown } =>
  isRecord(value) && typeof value['at'] === 'string' && !Number.isNaN(Date.parse(value['at']));

/**
 * The lines of a project folder, unread. A file that is not there or that cannot be read counts
 * as empty, like helm.json: no limit and no rule rests on it.
 */
export function load(folder: string): { at: string; who: unknown }[] {
  try {
    const saved: unknown = JSON.parse(fs.readFileSync(fileOf(folder), 'utf8'));
    const lines: unknown = isRecord(saved) ? saved['entries'] : null;
    return Array.isArray(lines) ? (lines as unknown[]).filter(isLine) : [];
  } catch {
    return [];
  }
}

const listeners = new Set<(folder: string, lines: readonly Logged[]) => void>();

/** Subscribes to newly written activity log entries. Returns an unsubscribe function. */
export function onNote(listener: (folder: string, lines: readonly Logged[]) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Adds lines to the log. It is read and written in one step, so two agents that end in the same
 * moment lose nothing of each other. It never throws: the work is done and kept, and a line that
 * cannot be written must not make it look failed.
 */
export function note(folder: string, ...lines: readonly Logged[]): void {
  if (!lines.length) return;
  const draft = `${fileOf(folder)}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    try {
      const entries = kept([...lines, ...load(folder)]);
      // The words of a run of Signal can name a person, so only the user of this Mac reads them.
      fs.writeFileSync(draft, JSON.stringify({ entries }, null, 2) + '\n', { mode: 0o600 });
      fs.renameSync(draft, fileOf(folder));
    } finally {
      // Gone already when the file got its name. In a folder that cannot be reached this fails too.
      fs.rmSync(draft, { force: true });
    }
    for (const listener of listeners) {
      try {
        listener(folder, lines);
      } catch {
        // A listener failure must never break logging.
      }
    }
  } catch (error) {
    console.error(`activity: ${error instanceof Error ? error.message : String(error)}`);
  }
}
