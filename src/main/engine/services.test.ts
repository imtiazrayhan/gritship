import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { known, stateOf, turnGithub } from './services';

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** A projects folder with one code project and one website. */
function projects() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-services-')));
  made.push(root);
  const put = (name: string, project: object) => {
    fs.mkdirSync(path.join(root, name));
    fs.writeFileSync(path.join(root, name, 'project.json'), JSON.stringify(project));
  };
  put('thing', { repo: 'https://github.com/owner/thing', site: null });
  put('example.com', { repo: null, site: 'https://www.example.com/' });
  return root;
}
const fileOf = (root: string, name = 'thing') => path.join(root, name, 'services.json');

describe('the switch of GitHub', () => {
  it('is off until the owner turns it on, and is kept in the folder of the project', () => {
    const root = projects();

    expect(known('thing', root)).toEqual({ github: false });
    expect(fs.existsSync(fileOf(root))).toBe(false);

    expect(turnGithub('thing', true, root)).toEqual({ github: true });
    expect(known('thing', root)).toEqual({ github: true });
    expect(JSON.parse(fs.readFileSync(fileOf(root), 'utf8'))).toEqual({ github: true });
    // No draft of the file is left beside it.
    expect(fs.readdirSync(path.join(root, 'thing')).sort()).toEqual([
      'project.json',
      'services.json',
    ]);

    expect(turnGithub('thing', false, root)).toEqual({ github: false });
    expect(known('thing', root)).toEqual({ github: false });
  });

  it('goes on only with a plain yes', () => {
    const root = projects();

    for (const on of [1, 'true', {}, [], null, undefined]) {
      expect(turnGithub('thing', on, root)).toEqual({ github: false });
    }
  });

  it('is there only for a project with a repo', () => {
    const root = projects();

    expect(turnGithub('example.com', true, root)).toEqual({ github: false });
    expect(fs.existsSync(fileOf(root, 'example.com'))).toBe(false);
    fs.writeFileSync(fileOf(root, 'example.com'), JSON.stringify({ github: true }));
    expect(known('example.com', root)).toEqual({ github: false });
    for (const name of ['nothing', '../thing', '', null, 7]) {
      expect(turnGithub(name, true, root)).toEqual({ github: false });
      expect(known(name, root)).toEqual({ github: false });
    }
    expect(fs.readdirSync(root).sort()).toEqual(['example.com', 'thing']);
  });

  it('is off when its file cannot be trusted', () => {
    const root = projects();

    for (const held of ['', '{', '[]', 'null', '"on"', '{"github":"true"}', '{"github":1}', '{}']) {
      fs.writeFileSync(fileOf(root), held);
      expect(stateOf(path.join(root, 'thing')), held).toEqual({ github: false });
    }
    fs.rmSync(fileOf(root));
    fs.mkdirSync(fileOf(root));
    expect(known('thing', root)).toEqual({ github: false });
  });
});
