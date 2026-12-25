// The services that the owner switched on for a project. A service is a place outside the product
// that holds something about it. With its switch on, GritShip reads a fixed list of things there
// before a run, and gives the answers to the agent as data. GitHub is in github.ts, and Gmail is
// in gmail.ts. The third switch asks no service: with it on, GritShip measures the live page
// itself, in pagespeed.ts. A switch is off until the owner turns it on, and no AI can turn it: its
// file is outside the folder of every job.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Services, Timed } from '../../shared/services';
import { isRecord } from './ask';
import { known as connections } from './mail';
import { find } from './profile';
import { projectsRoot } from './project';
import { known as releaseOf, namePage } from './release';

const OFF: Services = { github: false, gmail: false, speed: false };

const fileOf = (folder: string) => path.join(folder, 'services.json');

/** The switches of a project folder. All are off when the file is not there or cannot be trusted. */
export function stateOf(folder: string): Services {
  let saved: unknown;
  try {
    saved = JSON.parse(fs.readFileSync(fileOf(folder), 'utf8'));
  } catch {
    return OFF;
  }
  if (!isRecord(saved)) return OFF;
  const on = (name: keyof Services) => saved[name] === true;
  return { github: on('github'), gmail: on('gmail'), speed: on('speed') };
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

/** The services of a project as they are now. One without a repo has nothing on GitHub. */
export function known(name: unknown, root = projectsRoot): Services {
  const project = find(name, root);
  if (!project) return OFF;
  const now = stateOf(path.join(root, project.name));
  return project.repo ? now : { ...now, github: false };
}

/** Switches GitHub on or off for a project with a repo. Only a plain yes switches it on. */
export function turnGithub(name: unknown, on: unknown, root = projectsRoot): Services {
  const project = find(name, root);
  if (project?.repo) {
    const folder = path.join(root, project.name);
    save(folder, { ...stateOf(folder), github: on === true });
  }
  return known(name, root);
}

/**
 * Switches Gmail on or off for a project. Only a plain yes switches it on, and only while Gmail is
 * connected: what the owner says yes to is the reading of an inbox that they know. The connection
 * is for all projects, so it stands beside the folder that holds them.
 */
export function turnGmail(name: unknown, on: unknown, root = projectsRoot): Services {
  const project = find(name, root);
  if (project) {
    const folder = path.join(root, project.name);
    const there = connections(path.dirname(root)).some(({ service }) => service === 'gmail');
    save(folder, { ...stateOf(folder), gmail: on === true && there });
  }
  return known(name, root);
}

/**
 * Switches the measuring of the live page on or off for a project. Only a plain yes switches it on,
 * and only with an address: what the owner says yes to is the loading of a page that they named.
 * For a website that is its site. For a repo it is `url`, which is saved as the live page of the
 * project, unless the release is on and holds one already. When the address is gone later, the
 * switch stays as it is, like the one of Gmail without its connection.
 */
export function turnSpeed(name: unknown, on: unknown, url: unknown, root = projectsRoot): Timed {
  const project = find(name, root);
  const now = () => ({ services: known(name, root), release: releaseOf(name, root) });
  if (!project) return { ok: false, why: 'unknown', ...now() };
  const folder = path.join(root, project.name);
  if (on === true && project.repo && !namePage(folder, url)) {
    return { ok: false, why: 'link', ...now() };
  }
  save(folder, { ...stateOf(folder), speed: on === true });
  return { ok: true, ...now() };
}
