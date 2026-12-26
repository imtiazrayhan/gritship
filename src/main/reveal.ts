import { shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { find } from './engine/profile';
import { projectsRoot } from './engine/project';

/**
 * Resolves the validated Forge worktree directory `work/task-<id>` for a known project.
 * Returns null if the project or task id is invalid, escapes the project root, or does not exist.
 */
export function worktreePath(name: unknown, id: unknown, root = projectsRoot): string | null {
  if (typeof id !== 'number' || !Number.isInteger(id) || id < 1) return null;
  const project = find(name, root);
  if (!project || !project.repo) return null;
  const base = path.resolve(root, project.name, 'work');
  const folder = path.resolve(base, `task-${id}`);
  if (path.dirname(folder) !== base) return null;
  return fs.existsSync(folder) ? folder : null;
}

/** Reveals a task's Forge worktree folder in Finder. Returns false if the folder is missing. */
export function revealWorktree(name: unknown, id: unknown, root = projectsRoot): boolean {
  const folder = worktreePath(name, id, root);
  if (!folder) return false;
  shell.showItemInFolder(folder);
  return true;
}

/** Opens a task's Forge worktree folder in the user's default handler / editor. */
export async function launchWorktree(
  name: unknown,
  id: unknown,
  root = projectsRoot,
): Promise<boolean> {
  const folder = worktreePath(name, id, root);
  if (!folder) return false;
  const err = await shell.openPath(folder);
  return err === '';
}
