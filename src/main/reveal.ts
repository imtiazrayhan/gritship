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

/** Opens the folder of a task. False when there is none. It throws when macOS did not open it. */
export async function launchWorktree(
  name: unknown,
  id: unknown,
  root = projectsRoot,
): Promise<boolean> {
  const folder = worktreePath(name, id, root);
  if (!folder) return false;
  const refused = await shell.openPath(folder);
  if (refused) throw new Error(refused);
  return true;
}
