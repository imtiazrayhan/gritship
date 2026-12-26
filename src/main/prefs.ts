import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Prefs } from '../shared/prefs';
import { isRecord } from './engine/ask';
import { projectsRoot } from './engine/project';

const DEFAULTS: Prefs = { notifications: true };

const defaultRoot = () => path.dirname(projectsRoot);
const fileOf = (root: string) => path.join(root, 'prefs.json');

/** Reads app-wide preferences from disk, falling back to safe defaults. */
export function readPrefs(root = defaultRoot()): Prefs {
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(fileOf(root), 'utf8'));
    if (!isRecord(raw)) return { ...DEFAULTS };
    return {
      notifications: typeof raw['notifications'] === 'boolean' ? raw['notifications'] : true,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

/** Updates whether desktop notifications are enabled, saving atomically. */
export function setNotifications(on: unknown, root = defaultRoot()): Prefs {
  const next: Prefs = { ...readPrefs(root), notifications: on === true };
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const draft = `${fileOf(root)}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(draft, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(draft, fileOf(root));
  } finally {
    fs.rmSync(draft, { force: true });
  }
  return next;
}
