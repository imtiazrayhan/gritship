import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { acting, acts, hostOf, inside, onActing } from './acting';

const reads = (on: string) => ({ does: 'reads', on }) as const;

describe('what the agents of a project do now', () => {
  afterEach(() => {
    onActing(() => {});
    for (const skill of ['forge', 'radar', 'content', 'agents']) acts('thing', skill, null);
    acts('other', 'forge', null);
  });

  it('is kept for each agent of each project, by the skill of the job', () => {
    acts('thing', 'forge', reads('src/a.ts'));
    acts('thing', 'radar', { does: 'searches', on: null });
    acts('thing', 'content', { does: 'writes', on: 'blog/post.md' });
    acts('thing', 'agents', reads('README.md'));
    acts('other', 'review', { does: 'edits', on: 'b.ts' });

    expect(acting('thing')).toEqual({
      forge: reads('src/a.ts'),
      radar: { does: 'searches', on: null },
      beacon: { does: 'writes', on: 'blog/post.md' },
      own: reads('README.md'),
    });
    expect(acting('other')).toEqual({ forge: { does: 'edits', on: 'b.ts' } });
    expect(acting('none')).toEqual({});
    expect(acting(7)).toEqual({});
  });

  it('forgets what an agent did when its job has ended', () => {
    acts('thing', 'forge', reads('src/a.ts'));
    acts('thing', 'radar', reads('README.md'));

    acts('thing', 'forge', null);

    expect(acting('thing')).toEqual({ radar: reads('README.md') });
  });

  it('tells of a project only when an agent does something else than before', () => {
    const told: string[] = [];
    onActing((project) => told.push(project));

    acts('thing', 'forge', reads('src/a.ts'));
    acts('thing', 'forge', reads('src/a.ts'));
    acts('thing', 'forge', reads('src/b.ts'));
    acts('thing', 'forge', null);
    acts('thing', 'forge', null);

    expect(told).toEqual(['thing', 'thing', 'thing']);
  });

  it('keeps nothing of a job that is no work of an agent, or of no project', () => {
    const told: string[] = [];
    onActing((project) => told.push(project));

    acts('thing', undefined, reads('a.ts'));
    acts('thing', 'chat', reads('a.ts'));
    acts(undefined, 'forge', reads('a.ts'));
    // A name that every object has is no skill.
    acts('thing', 'constructor', reads('a.ts'));

    expect(acting('thing')).toEqual({});
    expect(told).toEqual([]);
  });
});

describe('inside', () => {
  it('names a file by its path from the folder of the job', () => {
    expect(inside('/work/task-1', '/work/task-1/src/a.ts')).toBe('src/a.ts');
    expect(inside('/work/task-1/', '/work/task-1/README.md')).toBe('README.md');
  });

  it('names no file that is not in the folder', () => {
    expect(inside('/work/task-1', '/work/task-12/a.ts')).toBeNull();
    expect(inside('/work/task-1', '/work/task-1')).toBeNull();
    expect(inside('/work/task-1', '/skills/forge/guide.md')).toBeNull();
    expect(inside('/work/task-1', 'src/a.ts')).toBeNull();
    expect(inside('/work/task-1', 7)).toBeNull();
  });

  it('knows the folder also by where a link leads', () => {
    const real = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-acting-')));
    const link = `${real}-link`;
    fs.symlinkSync(real, link);
    try {
      expect(inside(link, path.join(real, 'src', 'a.ts'))).toBe('src/a.ts');
    } finally {
      fs.rmSync(link);
      fs.rmSync(real, { recursive: true });
    }
  });

  it('makes one short line of a name', () => {
    expect(inside('/work', '/work/a\nb.ts')).toBe('a b.ts');
    expect(inside('/work', `/work/${'x'.repeat(500)}`)).toHaveLength(200);
  });
});

describe('hostOf', () => {
  it('names the host of an address, and nothing for what is none', () => {
    expect(hostOf('https://www.example.com/pricing?plan=1')).toBe('www.example.com');
    expect(hostOf('not an address')).toBeNull();
    expect(hostOf(undefined)).toBeNull();
  });
});
