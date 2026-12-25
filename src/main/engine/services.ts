// The services that the owner switched on for a project. A service is a command-line tool that
// is signed in on this Mac. With its switch on, GritShip has the tool read a fixed list of
// things before a run, and gives the answers to the agent as data. The first service is GitHub,
// in github.ts. A switch is off until the owner turns it on, and no AI can turn it: its file is
// outside the folder of every job.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Services } from '../../shared/services';
import { isRecord } from './ask';
import { find } from './profile';
import { projectsRoot } from './project';

const OFF: Services = { github: false };

const fileOf = (folder: string) => path.join(folder, 'services.json');

/** The switches of a project folder. All are off when the file is not there or cannot be trusted. */
export function stateOf(folder: string): Services {
  let saved: unknown;
  try {
    saved = JSON.parse(fs.readFileSync(fileOf(folder), 'utf8'));
  } catch {
    return OFF;
  }
  return isRecord(saved) ? { github: saved['github'] === true } : OFF;
}

function save(folder: string, services: Services): void {
  // Written whole or not at all: a run may read it in the same moment.
  const draft = `${fileOf(folder)}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(draft, JSON.stringify(services, null, 2) + '\n');
    fs.renameSync(draft, fileOf(folder));
  } finally {
    // Gone already when the file got its name.
    fs.rmSync(draft, { force: true });
  }
}

/** The folder of a project that can have a service. One without a repo has nothing on GitHub. */
function folderOf(name: unknown, root: string): string | null {
  const project = find(name, root);
  return project?.repo ? path.join(root, project.name) : null;
}

/** The services of a project as they are now. */
export function known(name: unknown, root = projectsRoot): Services {
  const folder = folderOf(name, root);
  return folder ? stateOf(folder) : OFF;
}

/** Switches GitHub on or off for a project. Only a plain yes switches it on. */
export function turnGithub(name: unknown, on: unknown, root = projectsRoot): Services {
  const folder = folderOf(name, root);
  if (!folder) return OFF;
  save(folder, { ...stateOf(folder), github: on === true });
  return stateOf(folder);
}
