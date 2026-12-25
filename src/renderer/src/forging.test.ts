import { describe, expect, it } from 'vitest';
import type { Forged } from '../../shared/board';
import { able, named, offer, outcome, plain, pledge, refusal, rest, shown, tally } from './forging';

const at = '2026-12-25T09:30:00.000Z';
const change = (more: object = {}): Forged => ({
  ok: true,
  at,
  by: 'claude',
  branch: 'gritship/task-4',
  folder: '~/.gritship/projects/thing/work/task-4',
  files: [
    { path: 'src/Footer.tsx', added: 1, removed: 1 },
    { path: 'logo.png', added: null, removed: null },
  ],
  more: 0,
  ...more,
});
const left = (why: string, detail: string | null = null) =>
  ({ ok: false, at, why, detail }) as Forged;

describe('able', () => {
  const repo = { repo: 'https://github.com/owner/thing' };

  it('is true for an open task of a repo that Forge could do alone', () => {
    expect(able({ auto: true }, repo)).toBe(true);
  });

  it('is false for a task for the owner, a closed task and a project without a repo', () => {
    expect(able({ auto: false }, repo)).toBe(false);
    expect(able({ auto: true, closed: { at, as: 'done' } }, repo)).toBe(false);
    expect(able({ auto: true }, { repo: null })).toBe(false);
  });
});

describe('offer', () => {
  it('names the button by what a press does', () => {
    expect(offer({ id: 4 }, null)).toBe('Have Forge do this');
    expect(offer({ id: 4, forged: change() }, null)).toBe('Have Forge start again');
    // After work that left no change there is nothing to start again from.
    expect(offer({ id: 4, forged: left('empty') }, null)).toBe('Have Forge do this');
    expect(offer({ id: 4, forged: change() }, 4)).toBe('Forge is at work…');
    expect(offer({ id: 4 }, 7)).toBe('Have Forge do this');
  });
});

describe('pledge', () => {
  it('says what Forge does and does not do, before the user starts it', () => {
    expect(pledge(false)).toBe(
      'Forge fetches the newest state of the repo and has an AI change the code for this task, in a folder and on a branch of its own. The AI reads the task and what is written under it. It runs no command of the repo, and nothing is committed or pushed. The work is on your AI plan and can take a few minutes.',
    );
    expect(pledge(true)).toMatch(/a few minutes\. The change that is there now is replaced\.$/);
  });
});

describe('refusal', () => {
  it('says why Forge did not begin', () => {
    expect(refusal('gone', null)).toBe('This task is not on the board any more.');
    expect(refusal('repo', null)).toBe(
      'This project has no repo, so there is no code that Forge could change.',
    );
    expect(refusal('closed', null)).toBe(
      'This task is closed. Open it again, and Forge can work on it.',
    );
    expect(refusal('owner', null)).toBe(
      'This task is not marked as one that Forge could do alone.',
    );
    expect(refusal('busy', '7')).toBe(
      'Forge works on task 7 of this project now. It does one task at a time.',
    );
    expect(refusal('busy', null)).toBe(
      'Forge works on another task of this project now. It does one task at a time.',
    );
  });

  it('says in the words of a reading what fails in the same way', () => {
    expect(refusal('ai', null)).toBe(
      'No AI tool is ready. Go back to the AI tools and connect one.',
    );
    expect(refusal('fetch', 'fatal: no route')).toContain(
      'could not be fetched: "fatal: no route"',
    );
    expect(refusal('failed', 'The disk is full.')).toBe(
      'That did not work: "The disk is full.". Try again.',
    );
    expect(refusal('unknown', null)).toContain('not in the folder of GritShip');
  });
});

describe('outcome', () => {
  it('says what Forge changed, with which tool, and where the change is', () => {
    expect(outcome(change(), 'UTC')).toBe(
      'Forge changed 2 files on 25 December 2026 at 09:30, with Claude Code. The change is on the branch gritship/task-4, in the folder ~/.gritship/projects/thing/work/task-4. It is not committed and not pushed.',
    );
    const one = change({ by: 'agy', files: [{ path: 'a.ts', added: 1, removed: 0 }] });
    expect(outcome(one, 'UTC')).toMatch(
      /^Forge changed one file on .*, with Gemini, through agy\. /,
    );
    // The files that the list leaves out are counted too.
    expect(outcome(change({ more: 40 }), 'UTC')).toMatch(/^Forge changed 42 files /);
  });

  it('says why Forge left no change', () => {
    const when = '25 December 2026 at 09:30';
    expect(outcome(left('blocked'), 'UTC')).toBe(
      `Forge left the code as it is, on ${when}. Its reason is under this task.`,
    );
    expect(outcome(left('empty'), 'UTC')).toBe(
      `Forge worked on this task on ${when}, and no file of the repo was changed.`,
    );
    expect(outcome(left('unsafe', 'vendor/.git'), 'UTC')).toBe(
      `Forge worked on this task on ${when}. Its AI left "vendor/.git" in the folder, which can make git run a program. GritShip removed the change.`,
    );
    expect(outcome(left('later', 'agy: out of quota'), 'UTC')).toBe(
      `No AI could do the work of Forge on ${when}: "agy: out of quota". Try again later.`,
    );
    expect(outcome(left('later'), 'UTC')).toBe(
      `No AI could do the work of Forge on ${when}. Try again later.`,
    );
    expect(outcome(left('failed', 'git said no.'), 'UTC')).toBe(
      `Forge could not finish its work on ${when}: "git said no.". Try again.`,
    );
  });
});

describe('tally', () => {
  it('counts the lines of a file, or says that it is no text', () => {
    expect(tally({ path: 'a', added: 12, removed: 3 })).toBe('+12 −3');
    expect(tally({ path: 'a', added: 0, removed: 0 })).toBe('+0 −0');
    expect(tally({ path: 'a', added: null, removed: null })).toBe('not text');
  });
});

describe('rest', () => {
  it('counts the files that the list leaves out', () => {
    expect(rest(1)).toBe('One more file was changed. The list does not name it.');
    expect(rest(7)).toBe('7 more files were changed. The list does not name them.');
  });
});

describe('named', () => {
  it('shows a path as it is', () => {
    expect(named('src/new file (1).tsx')).toBe('src/new file (1).tsx');
    expect(named('docs/überblick.md')).toBe('docs/überblick.md');
  });

  it('shows every letter that cannot be seen, so that no name reads as another', () => {
    // The letters of this name run backwards on a screen that obeys the mark in it.
    expect(named('a\u202Egnp.sh')).toBe('a\\u{202e}gnp.sh');
    expect(named('a\nb\tc\u0007\u200B')).toBe('a\\u{a}b\\u{9}c\\u{7}\\u{200b}');
  });
});

describe('plain', () => {
  it('keeps the lines of a text, and shows what cannot be seen in them', () => {
    expect(plain('+a\tb\n-c\r\n')).toBe('+a\tb\n-c\r\n');
    expect(plain('+if (admin\u202E) {\n')).toBe('+if (admin\\u{202e}) {\n');
    // A line end of an old Mac alone is no line end here.
    expect(plain('a\rb\u0000')).toBe('a\\u{d}b\\u{0}');
  });
});

describe('shown', () => {
  it('says nothing under a change that is shown whole', () => {
    expect(shown({ ok: true, text: '+a\n', cut: false })).toBeNull();
  });

  it('says what is not shown, and why', () => {
    expect(shown({ ok: true, text: '+a\n', cut: true })).toBe(
      'This is the start of the change. The file in the folder holds all of it.',
    );
    expect(shown({ ok: true, text: '', cut: false })).toBe('git shows no change to this file now.');
    expect(shown({ ok: false, why: 'gone', detail: null })).toBe(
      'This change is not in its folder any more. Discard it, or have Forge start again.',
    );
    expect(shown({ ok: false, why: 'failed', detail: 'fatal: bad object' })).toBe(
      'git could not show this change: "fatal: bad object".',
    );
    expect(shown({ ok: false, why: 'failed', detail: null })).toBe(
      'git could not show this change.',
    );
  });
});
