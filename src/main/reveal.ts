import { shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { find } from './engine/profile';
import { projectsRoot } from './engine/project';

/** The folder `work/task-<id>` where Forge works on a task, or null when there is none. */
export function worktreePath(name: unknown, id: unknown, root = projectsRoot): string | null {
  if (typeof id !== 'number' || !Number.isInteger(id) || id < 1) return null;
  const project = find(name, root);
  if (!project || !project.repo) return null;
  const base = path.resolve(root, project.name, 'work');
  const folder = path.resolve(base, `task-${id}`);
  if (path.dirname(folder) !== base) return null;
  return fs.existsSync(folder) ? folder : null;
}

export function revealWorktree(name: unknown, id: unknown): boolean {
  const folder = worktreePath(name, id);
  if (!folder) return false;
  shell.showItemInFolder(folder);
  return true;
}

export async function launchWorktree(name: unknown, id: unknown): Promise<boolean> {
  const folder = worktreePath(name, id);
  if (!folder) return false;
  const err = await shell.openPath(folder);
  return err === '';
}
