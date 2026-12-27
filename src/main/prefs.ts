import fs from 'node:fs';
import path from 'node:path';
import type { Prefs } from '../shared/prefs';
import { isRecord } from './engine/ask';
import { write } from './engine/atomic';
import { projectsRoot } from './engine/project';

const DEFAULTS: Prefs = { notifications: true };

const defaultRoot = () => path.dirname(projectsRoot);
const fileOf = (root: string) => path.join(root, 'prefs.json');

export function readPrefs(root = defaultRoot()): Prefs {
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(fileOf(root), 'utf8'));
    if (!isRecord(raw)) return { ...DEFAULTS };
    return {
      ...(raw['codex'] === true ? { codex: true } : {}),
      notifications: typeof raw['notifications'] === 'boolean' ? raw['notifications'] : true,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export const setNotifications = (on: unknown, root = defaultRoot()): Prefs =>
  save({ ...readPrefs(root), notifications: on === true }, root);

export function setCodex(on: unknown, root = defaultRoot()): Prefs {
  const next = readPrefs(root);
  if (on === true) next.codex = true;
  else delete next.codex;
  return save(next, root);
}

function save(next: Prefs, root: string): Prefs {
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  write(fileOf(root), next);
  return next;
}
