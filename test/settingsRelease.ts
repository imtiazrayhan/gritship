import fs from 'node:fs';
import path from 'node:path';
import { saveAutonomy } from '../src/main/engine/autonomy';
import { choose, known, setUrl } from '../src/main/engine/release';
import { turnSpeed } from '../src/main/engine/services';
import type { Bridge } from '../src/shared/bridge';
import type { Project } from '../src/shared/project';

/** The main process side of the Settings test, using the test's temporary projects folder. */
export function releaseFor(
  { name, folder, repo, site }: Project,
  look: (url: string) => Promise<boolean>,
): Pick<Bridge['release'], 'known' | 'url'> & Pick<Bridge['services'], 'speed'> {
  const root = path.dirname(folder);
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'project.json'), JSON.stringify({ repo, site }));
  saveAutonomy(folder, { mode: 'full' });
  choose(name, 'test:live', root);
  return {
    known: async (project) => known(project, root),
    url: (project, url) => setUrl(project, url, { root, look }),
    speed: async (project, on, url) => turnSpeed(project, on, url, root),
  };
}
