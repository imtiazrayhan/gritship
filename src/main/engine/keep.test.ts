import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ask, Later, type Io, type Job } from './ask';
import { keep } from './keep';

const made: string[] = [];
const temp = (name: string) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
  made.push(dir);
  return dir;
};
const ours = () => fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith('gritship-keep-'));

/** A repository in the state that an earlier round of work left it in. */
function repo() {
  const dir = temp('gritship-repo-');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const read = (file: string) => fs.readFileSync(path.join(dir, file), 'utf8');
  const has = (file: string) => fs.existsSync(path.join(dir, file));

  git('init', '-q');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'test');
  // A developer's own git settings must not decide whether this test can commit.
  git('config', 'commit.gpgsign', 'false');
  write('.gitignore', 'node_modules\n');
  write('a.txt', 'one\n');
  write('b.txt', 'two\n');
  git('add', '-A');
  git('commit', '-qm', 'first');
  // One staged edit, one edit that is not staged, one new file, and a folder that git ignores.
  write('a.txt', 'one, staged\n');
  git('add', 'a.txt');
  write('b.txt', 'two, edited\n');
  write('new.txt', 'earlier round\n');
  write('node_modules/x.js', 'installed\n');
  return { dir, git, write, read, has };
}

/** What a failed attempt leaves: a changed file, a deleted one, new ones, and a touched package. */
function spoil({ dir, write }: ReturnType<typeof repo>) {
  write('a.txt', 'half done\n');
  fs.rmSync(path.join(dir, 'b.txt'));
  write('stray.txt', 'left behind\n');
  write('src/deep/z.js', 'left behind\n');
  write('node_modules/x.js', 'touched\n');
}

const before = 'M  a.txt\n M b.txt\n?? new.txt\n';

describe('keep', () => {
  afterEach(() => {
    for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('puts a folder back exactly as it was', async () => {
    const work = repo();
    const staged = work.git('diff', '--cached');
    const back = await keep(work.dir);

    spoil(work);
    await back();
    back.done();

    expect(work.read('a.txt')).toBe('one, staged\n');
    expect(work.read('b.txt')).toBe('two, edited\n');
    expect(work.read('new.txt')).toBe('earlier round\n');
    expect(work.has('stray.txt')).toBe(false);
    expect(work.has('src')).toBe(false);
    expect(work.git('status', '--porcelain')).toBe(before);
    // The folder's own index is not touched.
    expect(work.git('diff', '--cached')).toBe(staged);
  });

  it('leaves alone what git ignores', async () => {
    const work = repo();
    const back = await keep(work.dir);

    spoil(work);
    await back();
    back.done();

    expect(work.read('node_modules/x.js')).toBe('touched\n');
  });

  it('can put the folder back more than once', async () => {
    const work = repo();
    const back = await keep(work.dir);

    spoil(work);
    await back();
    work.write('a.txt', 'second attempt\n');
    work.write('other.txt', 'second attempt\n');
    await back();
    back.done();

    expect(work.git('status', '--porcelain')).toBe(before);
    expect(work.read('a.txt')).toBe('one, staged\n');
  });

  it('works in a repository with nothing committed yet', async () => {
    const dir = temp('gritship-new-');
    execFileSync('git', ['init', '-q'], { cwd: dir });
    fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
    const back = await keep(dir);

    fs.writeFileSync(path.join(dir, 'a.txt'), 'changed\n');
    fs.writeFileSync(path.join(dir, 'b.txt'), 'new\n');
    await back();
    back.done();

    expect(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8')).toBe('one\n');
    expect(fs.existsSync(path.join(dir, 'b.txt'))).toBe(false);
  });

  it('leaves no file of its own behind', async () => {
    const work = repo();
    const start = ours();

    const back = await keep(work.dir);
    expect(ours().length).toBe(start.length + 1);
    back.done();
    expect(ours()).toEqual(start);

    // A folder that is not a git repository cannot be remembered.
    await expect(keep(temp('gritship-plain-'))).rejects.toThrow(/git add -A failed/);
    expect(ours()).toEqual(start);
  });
});

describe('ask, with a real folder', () => {
  afterEach(() => {
    for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  const job = (cwd: string): Job => ({
    prompt: 'p',
    schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] },
    model: ['gemini-4-neon-high', 'claude-opus-5-6'],
    edit: true,
    cwd,
  });
  const io = (engines: Io['engines']): Io => ({
    engines,
    unfit: async () => null,
    down: {},
    keep,
    log: () => {},
  });

  it('starts the next model from the folder as it was, and keeps its work', async () => {
    const work = repo();
    let seen: unknown[] = [];

    const answer = await ask(
      job(work.dir),
      io({
        agy: async () => {
          spoil(work);
          throw new Later('agy gave no answer (exit 124)');
        },
        claude: async () => {
          seen = [work.read('a.txt'), work.read('b.txt'), work.has('stray.txt')];
          work.write('fix.txt', 'done\n');
          return { value: { ok: true }, usage: null };
        },
      }),
    );

    expect(answer.by).toBe('claude');
    expect(seen).toEqual(['one, staged\n', 'two, edited\n', false]);
    expect(work.git('status', '--porcelain')).toBe('M  a.txt\n M b.txt\n?? fix.txt\n?? new.txt\n');
  });

  it('leaves nothing of the attempts when every model fails', async () => {
    const work = repo();

    await expect(
      ask(
        job(work.dir),
        io({
          agy: async () => {
            spoil(work);
            throw new Later('a');
          },
          claude: async () => {
            work.write('c.txt', 'x');
            throw new Later('b');
          },
        }),
      ),
    ).rejects.toThrow(/No model did the job/);

    expect(work.git('status', '--porcelain')).toBe(before);
  });
});
