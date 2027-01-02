import { describe, expect, it } from 'vitest';
import type { AiState } from '../../shared/ai';
import type { Checks, Forged } from '../../shared/board';
import {
  able,
  amiss,
  launched,
  mandate,
  marked,
  named,
  next,
  offer,
  outcome,
  plain,
  pledge,
  printout,
  proof,
  pulled,
  recheck,
  refusal,
  remedy,
  rest,
  rows,
  mended,
  unrevised,
  second,
  ship,
  shipped,
  shown,
  sited,
  stopped,
  switched,
  tally,
  unturned,
  verdict,
  way,
  watched,
} from './forging';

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

  it('is true for a task that strangers can have had a part in, when Forge could do it', () => {
    expect(able({ auto: false, outside: { able: true } }, repo)).toBe(true);
    expect(able({ auto: false, outside: { able: false } }, repo)).toBe(false);
  });
});

describe('offer', () => {
  it('names the button by what a press does', () => {
    expect(offer({ id: 4 }, null)).toBe('Run Forge on this');
    expect(offer({ id: 4, forged: change() }, null)).toBe('Re-run Forge');
    // The board says with `auto` that Helm may begin: then there is nothing to approve.
    const outside = { able: true };
    const page = (auto: boolean) => ({ id: 4, agent: 'growth' as const, outside, auto });
    expect(offer(page(false), null, 'beacon')).toBe('Approve and run Beacon');
    expect(offer(page(true), null, 'beacon')).toBe('Run Beacon on this');
    // After work that left no change there is nothing to start again from.
    expect(offer({ id: 4, forged: left('empty') }, null)).toBe('Run Forge on this');
    expect(offer({ id: 4, forged: change() }, 4)).toBe('Forge is at work…');
    expect(offer({ id: 4 }, 7)).toBe('Run Forge on this');
  });
});

describe('pledge', () => {
  it('says what Forge does and does not do, before the user starts it', () => {
    expect(pledge(false)).toBe(
      'Forge fetches the newest state of the repo and has an AI change the code for this task, in a folder and on a branch of its own. The AI reads the task and what is written under it, and runs no command. GritShip then runs the checks of the project on a copy of the change: it downloads the packages that the lockfile names, and runs the scripts lint, typecheck, test and build of package.json, shut in so that they read no file of yours and reach no other computer. When a check fails, the AI gets what the check printed and corrects its change, and stops after two corrections in a row that bring the checks no further, or after five in all. A second AI model then reads the change, and what it finds goes back to the first one once. When no check failed because of the change, the second reading left nothing to correct and nothing in the change holds it back, such as a changed script of package.json, GritShip commits the change with the name that git has for you and pushes the branch of the task to GitHub. Any other change it commits and pushes only when you press the button for it. For a branch that it pushed by itself, GritShip also makes the pull request, with gh, the command-line tool of GitHub, and with the sign-in that gh has on this Mac. Nothing reaches the main branch automatically. Use Assisted mode in Pull requests or merge the pull request on GitHub. The work is on your AI plan and can take a few minutes.',
    );
    expect(pledge(true)).toMatch(/a few minutes\. The change that is there now is replaced\.$/);
  });

  it('says that a change can reach the main branch, when the release is switched on', () => {
    const off = pledge(false);
    const on = pledge(false, 'https://thing.example/');

    expect(on).not.toContain('Nothing reaches the main branch');
    expect(on).toContain(
      'The release is switched on. When Require pull requests is on, Sentinel’s merge settings apply. Otherwise GritShip can release a change directly if checks pass and nothing requires your review, such as a new package. GritShip then looks at https://thing.example/ for 10 minutes, and undoes the release when the page stops answering. When it does not release such a change, it makes a pull request for it, with gh, the command-line tool of GitHub, and with the sign-in that gh has on this Mac.',
    );
    // The rest is the same, word for word.
    expect(on.replace(/The release is switched on.*?gh has on this Mac\./, '')).toBe(
      off.replace(/For a branch that it pushed by itself.*?merge the pull request on GitHub\./, ''),
    );
    expect(pledge(true, 'https://thing.example/')).toMatch(/replaced\.$/);
  });

  it('names the script of the owner that tests a release, when there is one', () => {
    const live = 'https://thing.example/';
    const more =
      ' After that, your script test:live tests the live site, and GritShip undoes the release when the script fails.';

    expect(pledge(false, live, 'test:live')).toContain(
      `undoes the release when the page stops answering.${more} When it does not release`,
    );
    // The rest is the same, and a script alone releases nothing.
    expect(pledge(false, live, 'test:live').replace(more, '')).toBe(pledge(false, live));
    expect(pledge(false, null, 'test:live')).toBe(pledge(false));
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
      'No AI tool is ready. Open the AI tools in Settings and connect one.',
    );
    expect(refusal('fetch', 'fatal: no route')).toContain(
      'could not be fetched: "fatal: no route"',
    );
    expect(refusal('failed', 'The disk is full.')).toBe(
      'That did not work: "The disk is full.". Try again.',
    );
    expect(refusal('unknown', null)).toContain('not in the folder of GritShip');
    // As the form for a new project says it.
    expect(refusal('space', null)).toBe(
      'Less than 2 GB is free on this Mac. Free some space, then try again.',
    );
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

describe('the push', () => {
  const when = '2026-12-25T09:45:00.000Z';
  const commit = 'a'.repeat(40);
  const failed = (why: string, detail: string | null = null, made: string | null = commit) =>
    change({ pushed: { ok: false, at: when, why, detail, commit: made } });
  const pushed = { ok: true, at: when, commit, base: 'main' };
  const sent = change({ pushed });
  const then = '2026-12-25T09:46:00.000Z';

  it('says that the folder of a change was removed, and that GitHub holds its branch', () => {
    const cleared = change({ pushed, cleared: '2026-12-26T08:00:00.000Z' });

    expect(outcome(cleared, 'UTC')).toBe(
      'Forge changed 2 files on 25 December 2026 at 09:30, with Claude Code. The change is on the branch gritship/task-4 on GitHub. Its folder on this Mac was removed when the task was closed.',
    );
  });

  it('says in the line of the change whether it is committed', () => {
    expect(outcome(failed('identity', null, null), 'UTC')).toMatch(
      /task-4\. It is not committed and not pushed\.$/,
    );
    expect(outcome(failed('offline'), 'UTC')).toMatch(
      /task-4\. It is committed there, and not pushed\.$/,
    );
    // What follows a push that worked is said with the push.
    expect(outcome(sent, 'UTC')).toMatch(
      /in the folder ~\/\.gritship\/projects\/thing\/work\/task-4\.$/,
    );
  });

  it('says why a change waits for the owner before it is pushed', () => {
    expect(shipped(change(), 'UTC')).toEqual({
      said: 'This change is on your Mac. Review the checks and files before sharing the branch on GitHub.',
      problem: false,
      sent: false,
    });
    expect(shipped(undefined)).toBeNull();
    expect(shipped(left('empty'))).toBeNull();
  });

  it('says what to look at first in a change, until it is on the main branch', () => {
    const held = [
      { stops: 'push', said: 'It changes .npmrc.' },
      { stops: 'release', said: 'It brings in left.' },
    ] as const;
    const list = held.map(({ said }) => said);
    const waits = change({ held: [...held] });

    expect(shipped(waits)?.said).toBe(
      'This change is on your Mac. Review the flagged changes before sharing the branch on GitHub.',
    );
    expect(watched(waits)).toEqual({ said: 'Look at this first:', list });
    // What only the main branch waits for was not the reason that nothing was pushed.
    expect(shipped(change({ held: [held[1]] }))?.said).toBe(shipped(change())?.said);

    const { pushed } = sent as Extract<Forged, { ok: true }>;
    expect(watched(change({ held: [...held], pushed }))).toEqual({
      said: 'GritShip puts no such change on the main branch by itself. Before you merge it, look at this:',
      list,
    });
    expect(watched(change())).toBeNull();
    expect(watched(left('empty'))).toBeNull();
    expect(watched(undefined)).toBeNull();
  });

  it('says where the change is after a push, and what the button opens', () => {
    expect(shipped(sent, 'UTC')).toEqual({
      said: 'GritShip committed the change and pushed the branch gritship/task-4 to GitHub on 25 December 2026 at 09:45. Nothing reached the main branch. The button at the top opens the page of GitHub on which you make the pull request, with the words of the task filled in.',
      problem: false,
      sent: true,
    });
  });

  it('names the pull request of a change, and has the button open it', () => {
    const did = change({ pushed, opened: { ok: true, at: then, number: 12 } });

    // The push is said without the way to a pull request by hand.
    expect(shipped(did, 'UTC')).toEqual({
      said: 'GritShip committed the change and pushed the branch gritship/task-4 to GitHub on 25 December 2026 at 09:45. Nothing reached the main branch.',
      problem: false,
      sent: true,
    });
    expect(pulled(did, 'UTC')).toEqual({
      said: 'Pull request 12 for this change was open on GitHub on 25 December 2026 at 09:46. The button at the top opens it. Use Pull requests to review it with Sentinel.',
      problem: false,
    });
    expect(way(did)).toBe('Open pull request 12');
  });

  it('says that the pull request was merged or closed, and asks for no merge any more', () => {
    const ended = (as: 'merged' | 'closed') =>
      change({
        pushed,
        held: [{ stops: 'release', said: 'It changes a workflow.' }],
        opened: { ok: true, at: then, number: 12, end: { as, at: then } },
      });

    expect(pulled(ended('merged'), 'UTC')).toEqual({
      said: 'Pull request 12 for this change was merged on GitHub on 25 December 2026 at 09:46. The task closed as done.',
      problem: false,
    });
    expect(shipped(ended('merged'), 'UTC')).toEqual({
      said: 'GritShip committed the change and pushed the branch gritship/task-4 to GitHub on 25 December 2026 at 09:45.',
      problem: false,
      sent: true,
    });
    expect(watched(ended('merged'))).toBeNull();
    expect(pulled(ended('closed'), 'UTC')).toEqual({
      said: 'Pull request 12 for this change was closed on GitHub on 25 December 2026 at 09:46, and not merged. Close this task, or revise the change.',
      problem: false,
    });
    expect(shipped(ended('closed'), 'UTC')?.said).toContain('Nothing reached the main branch.');
  });

  it('says why there is no pull request, and what the owner can do', () => {
    const not = (why: string, detail: string | null = null) =>
      change({ pushed, opened: { ok: false, at: then, why, detail } });
    const said = (why: string, detail: string | null = null) => pulled(not(why, detail), 'UTC');
    const hand =
      ' GritShip does not try again by itself. The button at the top opens the page of GitHub on which you make the pull request, with the words of the task filled in.';

    expect(said('tool')).toEqual({
      said: `GritShip made no pull request on 25 December 2026 at 09:46: gh, the command-line tool of GitHub, is not on this Mac. To have GritShip make the next one, install gh from cli.github.com, and run gh auth login in Terminal.${hand}`,
      problem: true,
    });
    expect(said('access', 'To get started with GitHub CLI, please run: gh auth login')?.said).toBe(
      `GritShip made no pull request on 25 December 2026 at 09:46. gh, the command-line tool of GitHub, has no sign-in on this Mac that may make one in this repo: "To get started with GitHub CLI, please run: gh auth login". To have GritShip make the next one, run gh auth login in Terminal, with an account that may write to this repo.${hand}`,
    );
    expect(said('offline', 'error connecting to api.github.com')?.said).toBe(
      `GitHub could not be reached for the pull request on 25 December 2026 at 09:46: "error connecting to api.github.com".${hand}`,
    );
    // gh can also end well and name no pull request, so this does not say that there is none.
    expect(said('failed', 'gh named no pull request of this repo.')?.said).toBe(
      `GritShip got no pull request from gh, the command-line tool of GitHub, on 25 December 2026 at 09:46: "gh named no pull request of this repo.".${hand}`,
    );
    expect(said('failed')?.said).toBe(
      `GritShip got no pull request from gh, the command-line tool of GitHub, on 25 December 2026 at 09:46.${hand}`,
    );
    for (const why of ['tool', 'access', 'offline', 'failed']) {
      expect(said(why)).toMatchObject({ problem: true });
      // The way by hand is said once.
      expect(shipped(not(why), 'UTC')).toEqual({
        said: 'GritShip committed the change and pushed the branch gritship/task-4 to GitHub on 25 December 2026 at 09:45. Nothing reached the main branch.',
        problem: false,
        sent: true,
      });
      expect(way(not(why))).toBe('Open the pull request page');
    }
  });

  it('says nothing of a pull request that was not tried for', () => {
    expect(pulled(undefined)).toBeNull();
    expect(pulled(left('empty'))).toBeNull();
    expect(pulled(change())).toBeNull();
    expect(pulled(sent)).toBeNull();
    expect(way(sent)).toBe('Open the pull request page');
  });

  it('says why a push did not work, and what to do about it', () => {
    const said = (why: string, detail: string | null = null) => shipped(failed(why, detail), 'UTC');

    expect(said('identity')).toEqual({
      said: 'GritShip committed nothing on 25 December 2026 at 09:45: git on this Mac has no name or no email to put on a commit. Set both in Terminal, with git config --global user.name and git config --global user.email. Then try the push again.',
      problem: true,
      sent: false,
    });
    expect(said('access', 'remote: Permission denied')?.said).toBe(
      'GitHub did not let git on this Mac write to the repo on 25 December 2026 at 09:45: "remote: Permission denied". Sign git in to an account that may write to this repo, then try the push again.',
    );
    expect(said('offline', 'Could not resolve host')?.said).toBe(
      'GitHub could not be reached on 25 December 2026 at 09:45: "Could not resolve host". Nothing was pushed. Try again later.',
    );
    expect(said('secret', 'a token of npm in .env, line 2')?.said).toBe(
      'GritShip pushed nothing on 25 December 2026 at 09:45: the change holds a token of npm in .env, line 2. Have Forge do the task again without it. If it is no secret, commit the change and push its branch yourself, in its folder.',
    );
    expect(said('moved')?.said).toBe(
      'GritShip pushed nothing on 25 December 2026 at 09:45. The branch gritship/task-4 on GitHub holds something that GritShip did not push, and GritShip writes over nothing of others. Delete that branch on GitHub or give it another name, then try the push again.',
    );
    expect(said('failed', 'pack-objects died')?.said).toBe(
      'The push failed on 25 December 2026 at 09:45: "pack-objects died". Nothing was pushed.',
    );
    expect(said('failed')?.said).toBe(
      'The push failed on 25 December 2026 at 09:45. Nothing was pushed.',
    );
    for (const why of ['access', 'offline', 'moved', 'failed']) {
      expect(said(why)).toMatchObject({ problem: true, sent: false });
    }
  });

  it('names the button that pushes, and shows none when the branch is on GitHub', () => {
    expect(ship(change())).toBe('Commit and push the branch');
    expect(ship(failed('offline'))).toBe('Try the push again');
    // The same change would be refused again.
    expect(ship(failed('secret'))).toBeNull();
    expect(ship(sent)).toBeNull();
    expect(ship(left('empty'))).toBeNull();
    expect(ship(undefined)).toBeNull();
  });
});

describe('the release', () => {
  const when = '2026-12-25T09:45:00.000Z';
  const then = '2026-12-25T09:46:00.000Z';
  const commit = 'abcdef0123456789'.padEnd(40, '0');
  const pushed = { ok: true, at: when, commit, base: 'main' };
  const url = 'https://thing.example/';
  const out = (more: object = {}) =>
    change({
      pushed,
      released: { ok: true, at: then, commit, base: 'main', url, test: 'held', ...more },
    });
  const not = (why: string, detail: string | null = null) =>
    change({ pushed, released: { ok: false, at: then, why, detail, url } });
  const said = (did: Forged, watching = false) => launched(did, watching, 'UTC');

  it('says nothing of a release where none was tried', () => {
    expect(launched(undefined, false)).toBeNull();
    expect(launched(left('empty'), false)).toBeNull();
    expect(launched(change(), false)).toBeNull();
    expect(launched(change({ pushed }), true)).toBeNull();
  });

  it('says that the main branch has the change, and how the look at the live page ended', () => {
    expect(said(out())).toEqual({
      said: 'GritShip pushed the change to the main branch main on 25 December 2026 at 09:46. The live page https://thing.example/ still answered 10 minutes later. That shows that the page is up. It does not show that the change is right.',
      problem: false,
    });
  });

  it('distinguishes deployment confirmation from availability and a mismatched revision', () => {
    const status = (revision: string | null) => said(out({ deployment: { at: then, revision } }));
    expect(status(commit)?.said).toContain('reported commit abcdef0123');
    expect(status(null)?.said).toContain('Deployment unconfirmed');
    expect(status('a'.repeat(40))?.problem).toBe(true);
  });
  it('says that it watches the live page, while it does', () => {
    expect(said(out({ test: null }), true)).toEqual({
      said: 'GritShip pushed the change to the main branch main on 25 December 2026 at 09:46. It now looks at https://thing.example/ every 30 seconds, for 10 minutes. When the page stops answering, GritShip undoes the release. Do not quit GritShip until then.',
      problem: false,
    });
  });

  it('says when the app was closed before the look at the live page ended', () => {
    expect(said(out({ test: null }))).toEqual({
      said: 'GritShip pushed the change to the main branch main on 25 December 2026 at 09:46. The look at the live page did not end: the app was closed, or this Mac had no network for an hour. Look at https://thing.example/ yourself. To undo the release by hand, revert the commit abcdef0123 on the main branch.',
      problem: true,
    });
  });

  it('says what the page did when GritShip watched it once more after it was started again', () => {
    const start =
      'GritShip pushed the change to the main branch main on 25 December 2026 at 09:46. The look at the live page did not end: the app was closed, or this Mac had no network for an hour.';
    const seen = (up: boolean) => out({ test: null, seen: { at: '2026-12-26T08:10:00.000Z', up } });

    expect(said(seen(true))).toEqual({
      said: `${start} When GritShip started again, it looked at https://thing.example/ for 10 more minutes, and the page still answered on 26 December 2026 at 08:10. That shows that the page is up. It does not show that the change is right.`,
      problem: false,
    });
    expect(said(seen(false))).toEqual({
      said: `${start} When GritShip started again, it looked at https://thing.example/ once more, and on 26 December 2026 at 08:10 the page had stopped answering. GritShip did not undo the release: it does not know what happened to the page while the app was closed. To undo the release by hand, revert the commit abcdef0123 on the main branch.`,
      problem: true,
    });
  });

  it('says that a release was undone, and that the change is still there', () => {
    const undo = { ok: true, at: '2026-12-25T09:49:00.000Z', commit: 'b'.repeat(40) };

    expect(said(out({ test: 'broke', undo }))).toEqual({
      said: 'GritShip pushed the change to the main branch main on 25 December 2026 at 09:46. Then the live page https://thing.example/ stopped answering. GritShip undid the release on 25 December 2026 at 09:49: the main branch got one more commit, which puts the files back as they were. Nothing was forced. Your host may need some minutes until the page shows that. The change is still on the branch gritship/task-4.',
      problem: true,
    });
  });

  it('says why a release was not undone, and how to undo it by hand', () => {
    const undone = (why: string, detail: string | null = null) =>
      said(out({ test: 'broke', undo: { ok: false, at: then, why, detail } }))?.said;
    const start =
      'GritShip pushed the change to the main branch main on 25 December 2026 at 09:46. Then the live page https://thing.example/ stopped answering. GritShip could not undo the release: ';
    const hand = ' To undo the release by hand, revert the commit abcdef0123 on the main branch.';

    expect(undone('moved')).toBe(
      `${start}the main branch got other commits since, and GritShip forces nothing.${hand}`,
    );
    expect(undone('guarded', 'GH006: Protected branch update failed')).toBe(
      `${start}GitHub did not take the commit that undoes it: "GH006: Protected branch update failed".${hand}`,
    );
    expect(undone('access', 'remote: Permission denied')).toBe(
      `${start}GitHub did not let git on this Mac write to the main branch: "remote: Permission denied".${hand}`,
    );
    expect(undone('offline', 'Could not resolve host')).toBe(
      `${start}GitHub could not be reached: "Could not resolve host". If this Mac lost its connection, the page may be fine.${hand}`,
    );
    expect(undone('failed', 'git commit-tree failed')).toBe(
      `${start}git said "git commit-tree failed".${hand}`,
    );
    expect(undone('failed')).toBe(`${start}git did not say why.${hand}`);
    // A test that broke, with no word of an undo: board.json holds an undo that cannot be read.
    expect(said(out({ test: 'broke' }))).toEqual({
      said: `GritShip pushed the change to the main branch main on 25 December 2026 at 09:46. Then the live page https://thing.example/ stopped answering. The release was not undone.${hand}`,
      problem: true,
    });
  });

  describe('with a script of the owner', () => {
    const script = 'test:live';
    const at = '2026-12-25T09:58:00.000Z';
    const tried = (end: Checks | null, more: object = {}) =>
      out({ test: 'held', trial: { script, end }, ...more });
    const ran = (ok: boolean): Checks => ({
      ran: true,
      at,
      steps: [{ name: script, ok, secs: 4, out: ok ? null : 'expected 200, got 500' }],
      left: [],
    });
    const start =
      'GritShip pushed the change to the main branch main on 25 December 2026 at 09:46. The live page https://thing.example/ still answered 10 minutes later.';
    const hand = ' To undo the release by hand, revert the commit abcdef0123 on the main branch.';

    it('says that the script runs, and when the app was closed before its end', () => {
      expect(said(tried(null), true)).toEqual({
        said: `${start} GritShip now runs your script test:live against the live site. This can take a few minutes. When the script fails, GritShip undoes the release. Do not quit GritShip until then.`,
        problem: false,
      });
      expect(said(tried(null))).toEqual({
        said: `${start} The run of your script test:live did not end: the app was closed before. Look at https://thing.example/ yourself.${hand}`,
        problem: true,
      });
    });

    it('says that the script passed, and what that shows', () => {
      expect(said(tried(ran(true)))).toEqual({
        said: `${start} Your script test:live passed against the live site on 25 December 2026 at 09:58. That shows only what the script tests.`,
        problem: false,
      });
    });

    it('says that the script failed, and what came of the undo', () => {
      const failed = `${start} Then your script test:live failed against the live site.`;
      const undo = { ok: true, at: '2026-12-25T09:59:00.000Z', commit: 'b'.repeat(40) };

      expect(said(tried(ran(false), { undo }))).toEqual({
        said: `${failed} GritShip undid the release on 25 December 2026 at 09:59: the main branch got one more commit, which puts the files back as they were. Nothing was forced. Your host may need some minutes until the page shows that. The change is still on the branch gritship/task-4.`,
        problem: true,
      });
      const moved = { ok: false, at, why: 'moved', detail: null };
      expect(said(tried(ran(false), { undo: moved }))).toEqual({
        said: `${failed} GritShip could not undo the release: the main branch got other commits since, and GritShip forces nothing.${hand}`,
        problem: true,
      });
      expect(said(tried(ran(false)))).toEqual({
        said: `${failed} The release was not undone.${hand}`,
        problem: true,
      });
    });

    it('says why the script did not run, and that this says nothing about the site', () => {
      const why = (kind: string, detail: string | null = null) =>
        said(tried({ ran: false, at, why: kind, detail } as Checks));
      const text = (reason: string) => ({
        said: `${start} Your script test:live did not run: ${reason} That says nothing about the live site, and the release stays.`,
        problem: true,
      });

      expect(why('none')).toEqual(
        text('the released commit has no script of that name in its package.json.'),
      );
      expect(why('manager')).toEqual(
        text(
          'the repo has no lockfile of npm, pnpm, yarn or bun, and GritShip installs only what such a file names.',
        ),
      );
      expect(why('tools')).toEqual(text('GritShip found no node and npm on this Mac.'));
      expect(why('tools', 'pnpm')).toEqual(text('GritShip found no pnpm on this Mac.'));
      expect(why('install', 'npm error code EUSAGE')).toEqual(
        text('the packages of the project could not be installed.'),
      );
      expect(why('failed', 'sh: playwright: command not found')).toEqual(
        text('it could not be started: "sh: playwright: command not found".'),
      );
    });
  });

  it('says what a script of the owner is, when it runs and what it reaches, before one is named', () => {
    const rest =
      'GritShip runs it once, when the live page still answered 10 minutes after the release. When the script fails, or takes longer than 5 minutes, GritShip undoes the release. When it could not run, the release stays, and the task says why.';
    const reach =
      'The script runs on a copy of the released commit, shut in like the checks. It reads no file of yours and gets no secret. Over https it reaches the host of the live page. When the site sends a visitor of that page on to another host, it reaches that one too. It reaches no other computer. The address of the live page is in the variable LIVE_URL. The fetch of Node.js 22.21 or later works there, and so does curl. A test that starts a browser, such as a test of a page with Playwright, does not.';
    const whose =
      'The script is the one of the released commit. So a change of Forge or Beacon can also change what the script tests.';

    expect(proof({ on: false, url: null })).toEqual([
      `You can name a script of package.json that tests the live site after each release. ${rest}`,
      reach,
      whose,
    ]);
    expect(proof({ on: true, url, script: 'test:live' })).toEqual([
      `The script test:live of package.json tests the live site after each release. ${rest}`,
      reach,
      whose,
    ]);
  });

  it('says why a change was not released, and that it stays on its branch', () => {
    const stays = ' The change stays on its branch, for a pull request.';
    const told = (why: string, detail: string | null = null) => said(not(why, detail))?.said;

    expect(told('down')).toBe(
      `GritShip did not release the change on 25 December 2026 at 09:46: the live page https://thing.example/ gave no answer before the release, so a look at it afterwards would prove nothing.${stays}`,
    );
    expect(told('moved')).toBe(
      `GritShip did not release the change on 25 December 2026 at 09:46: the main branch on GitHub got other commits after Forge began, and GritShip forces nothing.${stays}`,
    );
    expect(told('guarded', 'GH006: Protected branch update failed')).toBe(
      `GitHub did not take the change on the main branch on 25 December 2026 at 09:46: "GH006: Protected branch update failed". A rule of the repo protects that branch.${stays}`,
    );
    expect(told('access', 'remote: Permission denied')).toBe(
      `GitHub did not let git on this Mac write to the main branch on 25 December 2026 at 09:46: "remote: Permission denied".${stays}`,
    );
    expect(told('offline')).toBe(
      `GitHub could not be reached for the release on 25 December 2026 at 09:46.${stays}`,
    );
    expect(told('failed', 'pack-objects died')).toBe(
      `The release failed on 25 December 2026 at 09:46: "pack-objects died".${stays}`,
    );
    for (const why of ['down', 'moved', 'guarded', 'access', 'offline', 'failed']) {
      expect(said(not(why))).toMatchObject({ problem: true });
    }
  });

  it('offers no pull request for a change that the main branch has', () => {
    const sent =
      'GritShip committed the change and pushed the branch gritship/task-4 to GitHub on 25 December 2026 at 09:45.';

    // GitHub has nothing to pull then, also after an undo.
    for (const did of [out(), out({ test: null }), out({ test: 'broke' })]) {
      expect(shipped(did, 'UTC')).toEqual({ said: sent, problem: false, sent: false });
    }
    // A change that was not released is still one for a pull request.
    expect(shipped(not('down'), 'UTC')).toMatchObject({
      said: expect.stringContaining('Nothing reached the main branch.') as unknown,
      sent: true,
    });
  });

  it('says what the switch does, off and on', () => {
    const what =
      'unless you require pull requests, an eligible change can go straight to the main branch without a person reading it first. That is a change on which every check passed, in which a second AI model found nothing to correct, and in which there is nothing for you to look at first, such as a changed script of package.json, a new package, a test that is left out or a change of the database. Any other change waits for you. The following applies to direct releases.';

    expect(mandate({ on: false, url: null })).toBe(
      `With this switch on, Forge and Beacon release by themselves: ${what} GritShip looks at the live page before the release and for 10 minutes after it, and undoes a release after which the page stops answering. That the page answers does not show that a change is right. To switch it on, name the live page of the product. GritShip looks at it once, and it must answer.`,
    );
    expect(mandate({ on: true, url })).toBe(
      `Forge and Beacon release by themselves for this project: ${what} GritShip looks at https://thing.example/ before the release and for 10 minutes after it, and undoes a release after which the page stops answering. That the page answers does not show that a change is right. To name another page, change "Live website URL" in Settings.`,
    );
    // Off with an address that was named before.
    expect(mandate({ on: false, url })).toBe(mandate({ on: false, url: null }));
  });

  it('says why the switch was not turned', () => {
    expect(unturned('link')).toBe(
      'This is not the address of a page on the web. Type one such as www.your-product.com.',
    );
    expect(unturned('down')).toBe(
      'The page gave no answer, or it answered with an error or asked for a sign-in. The switch stays as it was: GritShip tests a release on a page that answers.',
    );
    expect(unturned('repo')).toBe('This project has no repo, so there is nothing to release.');
    expect(unturned('script')).toBe(
      'This is not the name of a script. Type one as it stands in the package.json of the repo, such as test:live. It has at most 64 letters, digits and the signs : _ . - and does not begin with a dash.',
    );
    expect(unturned('unknown')).toBe(
      'This project is not in the folder of GritShip any more. Go back to the projects.',
    );
  });
});

describe('the checks of the project', () => {
  const ran = (
    steps: [string, boolean, number, (string | null)?][],
    rest: string[] = [],
  ): Checks => ({
    ran: true,
    at: '2026-12-25T09:35:00.000Z',
    steps: steps.map(([name, ok, secs, out]) => ({ name, ok, secs, out: out ?? null })),
    left: rest,
  });
  const not = (why: string, detail: string | null = null) =>
    ({ ran: false, at: '2026-12-25T09:35:00.000Z', why, detail }) as Checks;
  const all = ran([
    ['lint', true, 4],
    ['typecheck', true, 0],
    ['test', true, 61],
    ['build', true, 600],
  ]);
  const broke = ran(
    [
      ['lint', true, 4],
      ['test', false, 75, 'FAIL src/a.test.ts\n  expected 1 to be 2'],
    ],
    ['build'],
  );

  it('says how they ended on a change', () => {
    expect(verdict(all, 'UTC')).toBe(
      'All 4 checks of the project passed on 25 December 2026 at 09:35.',
    );
    expect(verdict(ran([['test', true, 2]]), 'UTC')).toBe(
      'The check of the project passed on 25 December 2026 at 09:35.',
    );
    expect(verdict(broke, 'UTC')).toBe(
      'The check "test" of the project failed on 25 December 2026 at 09:35. What comes after it was not run.',
    );
    expect(verdict(ran([['build', false, 9, null]]), 'UTC')).toBe(
      'The check "build" of the project failed on 25 December 2026 at 09:35.',
    );
    expect(verdict(undefined)).toBe('The checks of the project were not run on this change.');
  });

  /** The same checks, with the mark on the ones that fail on the repo without the change too. */
  const apart = (checks: Checks, ...names: string[]): Checks =>
    checks.ran
      ? {
          ...checks,
          steps: checks.steps.map((step) =>
            names.includes(step.name) ? { ...step, alone: true as const } : step,
          ),
        }
      : checks;
  const aside = apart(
    ran([
      ['lint', true, 4],
      ['test', false, 75, 'Error: Electron failed to install correctly'],
      ['build', true, 9],
    ]),
    'test',
  );

  it('sets a check aside that fails on the repo without the change too', () => {
    expect(verdict(aside, 'UTC')).toBe(
      'The check "test" fails on the repo without this change too, so it says nothing about this change. The other 2 checks passed on 25 December 2026 at 09:35.',
    );
    const two = apart(
      ran([
        ['lint', false, 4],
        ['test', false, 75],
        ['build', true, 9],
      ]),
      'lint',
      'test',
    );
    expect(verdict(two, 'UTC')).toBe(
      'The checks "lint", "test" fail on the repo without this change too, so they say nothing about this change. The other check passed on 25 December 2026 at 09:35.',
    );
    expect(verdict(apart(ran([['test', false, 75]]), 'test'), 'UTC')).toBe(
      'The check "test" fails on the repo without this change too, so it says nothing about this change. No other check ran on 25 December 2026 at 09:35.',
    );
    // A check that the change broke is named first, as without the other one.
    const both = apart(
      ran(
        [
          ['lint', false, 4],
          ['test', false, 75, 'FAIL src/a.test.ts'],
        ],
        ['build'],
      ),
      'lint',
    );
    expect(verdict(both, 'UTC')).toBe(
      'The check "test" of the project failed on 25 December 2026 at 09:35. What comes after it was not run. The check "lint" fails on the repo without this change too, so it says nothing about this change.',
    );
    // Only what the change broke is wrong with the change, and only that is printed there.
    expect(amiss(aside)).toBe(false);
    expect(amiss(both)).toBe(true);
    expect(printout(aside)).toBeNull();
    expect(printout(both)).toBe('FAIL src/a.test.ts');
    expect(rows(aside)).toEqual([
      { name: 'lint', said: 'passed in 4 s', state: 'passed' },
      { name: 'test', said: 'fails without this change too', state: 'left' },
      { name: 'build', said: 'passed in 9 s', state: 'passed' },
    ]);
  });

  it('says why they did not run', () => {
    expect(verdict(not('none'), 'UTC')).toBe(
      'GritShip found no check to run. It runs the scripts lint, typecheck, test and build of a package.json, and this repo has none of them.',
    );
    // Written on a board before GritShip could use another tool than npm.
    expect(verdict(not('manager', 'pnpm'), 'UTC')).toBe(
      'GritShip did not run the checks on 25 December 2026 at 09:35. It could not install packages with pnpm then, and now it can. Run the checks again.',
    );
    expect(verdict(not('manager'), 'UTC')).toBe(
      'GritShip did not run the checks. The repo has no lockfile of npm, pnpm, yarn or bun, and GritShip installs only what such a file names.',
    );
    expect(verdict(not('tools'), 'UTC')).toBe(
      'GritShip did not run the checks. It found no node and npm on this Mac.',
    );
    expect(verdict(not('tools', 'pnpm'), 'UTC')).toBe(
      'GritShip did not run the checks. This project installs its packages with pnpm, and GritShip found no pnpm on this Mac.',
    );
    expect(verdict(not('install', 'npm error code E404'), 'UTC')).toBe(
      'GritShip did not run the checks on 25 December 2026 at 09:35. The packages of the project could not be installed.',
    );
    expect(verdict(not('space'), 'UTC')).toBe(
      'GritShip did not run the checks on 25 December 2026 at 09:35, because less than 2 GB was free on this Mac. Free some space, then run the checks again.',
    );
    expect(verdict(not('failed', 'git could not copy the change.'), 'UTC')).toBe(
      'GritShip could not run the checks on 25 December 2026 at 09:35: "git could not copy the change.".',
    );
    expect(verdict(not('failed'), 'UTC')).toBe(
      'GritShip could not run the checks on 25 December 2026 at 09:35.',
    );
  });

  it('say what GritShip made of the commands of the site that Beacon named', () => {
    const blob = 'a'.repeat(40);
    const files = (count: number) =>
      Array.from({ length: count }, (_, n) => ({ path: `cards/${n}.png`, blob }));
    const said = (scripts: string[], end?: object) =>
      sited(change({ worker: 'beacon', commands: { scripts, ...(end && { end }) } }));
    const good = (count: number, more: object = {}) => ({
      ok: true,
      at,
      files: files(count),
      ...more,
    });

    expect(said(['cards'], good(1))).toBe(
      'GritShip ran the command "cards" of the site for Beacon, and added one file to this change.',
    );
    expect(said(['cards', 'index'], good(3))).toBe(
      'GritShip ran the commands "cards", "index" of the site for Beacon, and added 3 files to this change.',
    );
    expect(said(['cards'], good(0))).toBe(
      'GritShip ran the command "cards" of the site for Beacon, and added no file to this change.',
    );
    expect(said(['cards'], good(1, { left: 1 }))).toBe(
      'GritShip ran the command "cards" of the site for Beacon, and added one file to this change. It left out one file, such as a link, a file that git ignores or filters, one that names a folder of this Mac, or one that is written differently each time.',
    );
    expect(said(['cards', 'index'], good(2, { left: 4, alone: ['index'] }))).toMatch(
      /^GritShip ran the command "cards" of the site .* added 2 files .* It left out 4 files, .* GritShip did not run the command "index" of the site on this change, since it fails on the repo without this change too\.$/,
    );
    expect(said(['cards', 'index'], good(0, { alone: ['cards', 'index'] }))).toBe(
      'GritShip did not run the commands "cards", "index" of the site on this change, since they fail on the repo without this change too.',
    );
    expect(said(['cards'], { ok: false, at, why: 'large', detail: null })).toBe(
      'GritShip added no file of the command "cards" of the site: they would be more than it adds to a change.',
    );
    expect(said(['cards'], { ok: false, at, why: 'failed', detail: 'no room' })).toBe(
      'GritShip added no file of the command "cards" of the site, since it could not tell or keep what was written: "no room".',
    );

    // Nothing is said of a change without one, and before they ran.
    expect(said(['cards'])).toBeNull();
    expect(sited(change())).toBeNull();
    expect(sited(left('empty'))).toBeNull();
    expect(sited(undefined)).toBeNull();
  });

  it('marks what is wrong, and not what is only a limit', () => {
    expect([all, undefined, not('none'), not('manager', 'pnpm')].map(amiss)).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect([broke, not('tools'), not('install'), not('space'), not('failed')].map(amiss)).toEqual([
      true,
      true,
      true,
      true,
      true,
    ]);
  });

  it('says which background services were switched off or on while the checks ran', () => {
    const marked = (changed: { name: string; off: boolean; was: boolean | null }[], more = 0) =>
      switched({ ...all, marks: { changed, more } });

    expect(marked([{ name: 'com.me.bot', off: true, was: false }])).toEqual([
      'While the checks ran, macOS was told to switch a background service of this Mac off or on. A check can do that. So can you, or another program. GritShip changed nothing.',
      '"com.me.bot" is now marked as switched off. macOS does not load it the next time, for example after a restart. To switch it on again, run this in the Terminal: launchctl enable gui/$(id -u)/com.me.bot',
    ]);
    expect(
      marked(
        [
          { name: 'com.me.old', off: false, was: true },
          { name: 'com.me.new', off: false, was: null },
        ],
        1,
      ),
    ).toEqual([
      'While the checks ran, macOS was told to switch 3 background services of this Mac off or on. A check can do that. So can you, or another program. GritShip changed nothing.',
      '"com.me.old" was switched off, and is now marked as switched on. To switch it off again, run this in the Terminal: launchctl disable gui/$(id -u)/com.me.old',
      '"com.me.new" is now marked as switched on. It had no mark before. That changes something only for a service whose own file says that it is switched off.',
      'One more mark changed. This lists all marks: launchctl print-disabled gui/$(id -u)',
    ]);
    expect(marked([{ name: 'a', off: true, was: null }], 1)[0]).toMatch(
      /^While the checks ran, macOS was told to switch 2 background services of this Mac off or on\./,
    );
    expect(marked([{ name: 'a', off: true, was: null }], 12).at(-1)).toBe(
      '12 more marks changed. This lists all marks: launchctl print-disabled gui/$(id -u)',
    );
  });

  it('gives no command for a service whose name could do harm in one', () => {
    // A check can give a mark any name, and the command is made to be copied.
    for (const name of ['x; rm -rf ~', 'a b', '$(id)', 'a`b`', 'a/../b', 'com.me.bot\u202e', '']) {
      const [, said] = switched({
        ...all,
        marks: { changed: [{ name, off: true, was: null }], more: 0 },
      });

      expect(said).toMatch(
        /Its name holds letters that do not belong in a command, so none is given here\.$/,
      );
      expect(said).not.toContain('launchctl');
    }
    // A letter that cannot be seen is shown as its number.
    expect(
      switched({
        ...all,
        marks: { changed: [{ name: 'bot\u202e', off: true, was: null }], more: 0 },
      })[1],
    ).toMatch(/^"bot\\u\{202e\}" is now marked/);
  });

  it('says so when the marks of the background services could not be read', () => {
    expect(switched({ ...all, marks: 'unread' })).toEqual([
      'GritShip could not read which background services of this Mac are marked as switched off. So it cannot say whether a check changed a mark. This lists the marks: launchctl print-disabled gui/$(id -u)',
    ]);
  });

  it('says nothing of background services when no mark changed', () => {
    expect(switched(all)).toEqual([]);
    // The script of the owner that tests the live site can do the same.
    const [first] = switched({ ...all, marks: { changed: [], more: 1 } }, 'test:live');
    expect(first).toBe(
      'While your script test:live ran, macOS was told to switch a background service of this Mac off or on. A script can do that. So can you, or another program. GritShip changed nothing.',
    );
    expect(switched({ ...all, marks: 'unread' }, 'test:live')).toEqual([
      'GritShip could not read which background services of this Mac are marked as switched off. So it cannot say whether your script test:live changed a mark. This lists the marks: launchctl print-disabled gui/$(id -u)',
    ]);
    expect(switched(not('none'))).toEqual([]);
    expect(switched(undefined)).toEqual([]);
  });

  it('lists passing regression files with the checks', () => {
    const file = 'gritship-regression-1.test.js';
    expect(
      rows({
        ran: true,
        at: '2026-12-20T08:00:00.000Z',
        steps: [{ name: 'test', ok: true, secs: 1, out: null, regressions: [file] }],
        left: [],
      }),
    ).toContainEqual({ name: file, said: 'Regression test passed', state: 'passed' });
  });
  it('lists them one by one: how long each ran, and what did not run', () => {
    expect(rows(all)).toEqual([
      { name: 'lint', said: 'passed in 4 s', state: 'passed' },
      { name: 'typecheck', said: 'passed in under 1 s', state: 'passed' },
      { name: 'test', said: 'passed in 1 min 1 s', state: 'passed' },
      { name: 'build', said: 'passed in 10 min 0 s', state: 'passed' },
    ]);
    expect(rows(broke)).toEqual([
      { name: 'lint', said: 'passed in 4 s', state: 'passed' },
      { name: 'test', said: 'failed after 1 min 15 s', state: 'failed' },
      { name: 'build', said: 'not run', state: 'left' },
    ]);
    // A full minute is said as a minute.
    const minute = ran([
      ['lint', true, 59],
      ['test', true, 60],
    ]);
    expect(rows(minute).map((row) => row.said)).toEqual(['passed in 59 s', 'passed in 1 min 0 s']);
    expect(rows(not('none'))).toEqual([]);
    expect(rows(undefined)).toEqual([]);
  });

  it('gives what the failed check printed, or the tool that could not install', () => {
    expect(printout(broke)).toBe('FAIL src/a.test.ts\n  expected 1 to be 2');
    expect(printout(not('install', 'npm error code E404'))).toBe('npm error code E404');
    // The name of a missing tool is in the sentence already.
    expect(printout(not('tools', 'pnpm'))).toBeNull();
    expect(printout(ran([['build', false, 9, null]]))).toBeNull();
    // A short reason is in the sentence already.
    expect(printout(not('failed', 'git could not copy the change.'))).toBeNull();
    expect(printout(not('manager', 'pnpm'))).toBeNull();
    expect(printout(all)).toBeNull();
    expect(printout(undefined)).toBeNull();
  });

  it('offers to have Forge go on with a change that a check fails because of', () => {
    const repo = { repo: 'https://github.com/o/thing' };
    const on = (checks: Checks | undefined, more: object = {}) =>
      remedy({ auto: true, forged: change({ checks }), ...more }, repo);

    expect(on(broke)).toBe('Have Forge correct it');
    // The agent that made the change corrects it.
    expect(remedy({ auto: true, forged: change({ checks: broke, worker: 'beacon' }) }, repo)).toBe(
      'Have Beacon correct it',
    );
    // Nothing to correct: no check fails, none ran, or the one that fails does so without the change.
    expect(on(all)).toBeNull();
    expect(on(undefined)).toBeNull();
    expect(on(not('install', 'npm error code E404'))).toBeNull();
    expect(on(aside)).toBeNull();
    // Not where Forge may not work: a task for the owner, a closed one, a project without a repo.
    expect(on(broke, { auto: false })).toBeNull();
    expect(on(broke, { closed: { at: '2026-12-25T09:00:00.000Z', as: 'done' } })).toBeNull();
    expect(remedy({ auto: true, forged: change({ checks: broke }) }, { repo: null })).toBeNull();
    // No change to go on with.
    expect(remedy({ auto: true }, repo)).toBeNull();
  });

  it('names the button by whether they ran before', () => {
    expect(recheck(undefined)).toBe('Run the checks');
    expect(recheck(all)).toBe('Run the checks again');
    expect(recheck(not('tools'))).toBe('Run the checks again');
  });
});

describe('unrevised', () => {
  const none = (stop: string, detail: string | null = null, more: object = {}) =>
    unrevised(change({ unrevised: { at, stop, detail }, ...more }), 'UTC');

  it('says why the change is not revised, and that it is as it was', () => {
    const when = '25 December 2026 at 09:30';
    expect(none('blocked')).toBe(
      `Forge did not revise the change on ${when}. Its reason is under this task. The change is as it was before.`,
    );
    expect(none('same', null, { worker: 'beacon' })).toBe(
      `Beacon was asked to revise the change on ${when}, and changed no file. The change is as it was before.`,
    );
    expect(none('later', 'claude: out of quota')).toBe(
      `No AI could revise the change on ${when}: "claude: out of quota". Try again later. The change is as it was before.`,
    );
    expect(none('failed', 'boom')).toBe(
      `Forge could not revise the change on ${when}: "boom". The change is as it was before.`,
    );
  });

  it('says nothing without a revision that failed', () => {
    expect(unrevised(undefined)).toBeNull();
    expect(unrevised(change())).toBeNull();
    expect(unrevised(left('blocked'))).toBeNull();
  });
});

describe('mended', () => {
  const passed: Checks = {
    ran: true,
    at: '2026-12-25T09:35:00.000Z',
    steps: [{ name: 'test', ok: true, secs: 3, out: null }],
    left: [],
  };
  const broke: Checks = {
    ...passed,
    steps: [{ name: 'test', ok: false, secs: 3, out: 'FAIL a.test.ts' }],
    left: ['build'],
  };
  const fixed = (made: number, stop: string | null, checks: Checks, detail: string | null = null) =>
    mended(change({ checks, fixes: { made, stop, detail } }));

  it('says that Forge tries no more by itself when a check still fails', () => {
    expect(fixed(2, null, broke)).toBe(
      'Forge corrected its change 2 times after a check failed. A check still fails, and Forge does not try again by itself.',
    );
  });

  it('says why Forge did not correct a change', () => {
    expect(fixed(0, 'blocked', broke)).toBe(
      'Forge was asked to correct the change, and did not. Its reason is under this task.',
    );
    expect(fixed(0, 'same', broke)).toBe(
      'Forge was asked to correct the change, and changed no file.',
    );
    expect(fixed(0, 'later', broke, 'claude: out of quota')).toBe(
      'No AI could correct the change: "claude: out of quota". Try again later.',
    );
    expect(fixed(0, 'later', broke)).toBe('No AI could correct the change. Try again later.');
    expect(fixed(0, 'failed', broke, 'The disk is full.')).toBe(
      'Forge could not correct the change: "The disk is full.".',
    );
    expect(fixed(2, 'round', broke)).toBe(
      'Forge corrected its change 2 times after a check failed. A check fails now as it did before an earlier correction, and Forge does not try again by itself.',
    );
    expect(fixed(0, 'marks', broke)).toBe(
      'Forge did not try to correct the change, because a background service was switched off or on while the checks ran. Look at the change first.',
    );
  });

  it('says both when Forge corrected a change and then stopped', () => {
    expect(fixed(1, 'blocked', broke)).toBe(
      'Forge corrected its change once after a check failed. Forge was asked to correct the change again, and did not. Its reason is under this task.',
    );
    expect(fixed(1, 'same', broke)).toBe(
      'Forge corrected its change once after a check failed. Forge was asked to correct the change again, and changed no file.',
    );
    expect(fixed(1, 'later', broke)).toBe(
      'Forge corrected its change once after a check failed. No AI could correct the change again. Try again later.',
    );
    expect(fixed(1, 'failed', broke)).toBe(
      'Forge corrected its change once after a check failed. Forge could not correct the change again.',
    );
    expect(fixed(1, 'marks', broke)).toBe(
      'Forge corrected its change once after a check failed. Forge did not try to correct the change again, because a background service was switched off or on while the checks ran. Look at the change first.',
    );
  });

  it('says that Forge had worked for as long as it may', () => {
    expect(fixed(2, 'time', broke)).toBe(
      'Forge corrected its change 2 times after a check failed. Forge did not try to correct the change again, because it had worked on this task for 90 minutes.',
    );
  });

  it('says only what Forge did once the checks pass', () => {
    // "Run the checks again" can pass later. Why Forge stopped then is no news any more.
    expect(fixed(1, 'later', passed, 'claude: out of quota')).toBe(
      'Forge corrected its change once after a check failed.',
    );
    expect(fixed(0, 'blocked', passed)).toBeNull();
    // The same holds when the checks could not run then: no check is known to fail.
    const unrun: Checks = { ran: false, at: passed.at, why: 'install', detail: 'npm error' };
    expect(fixed(2, null, unrun)).toBe('Forge corrected its change 2 times after a check failed.');
    expect(fixed(0, 'same', unrun)).toBeNull();
  });

  it('names a check that failed once and passed when it ran again', () => {
    const flaky = (made: number, checks: Checks) =>
      mended(change({ checks, fixes: { made, stop: null, detail: null, flaky: 'test' } }));
    const once =
      'The check "test" failed once and passed when it ran again on the same change. What Forge said of it is under this task.';

    expect(flaky(0, passed)).toBe(once);
    expect(flaky(2, passed)).toBe(
      `Forge corrected its change 2 times after a check failed. ${once}`,
    );
    expect(
      mended(
        change({
          worker: 'beacon',
          checks: passed,
          fixes: { made: 0, stop: null, detail: null, flaky: 'test' },
        }),
      ),
    ).toBe(once.replace('Forge', 'Beacon'));
  });

  it('says nothing of a check that fails on the repo without the change too', () => {
    const aside: Checks = {
      ...passed,
      steps: [{ name: 'test', ok: false, secs: 3, out: 'no Electron', alone: true }],
    };

    // Nothing is open on the change: Forge is not said to have given up on it.
    expect(fixed(1, null, aside)).toBe(fixed(1, null, passed));
    expect(fixed(0, null, aside)).toBe(fixed(0, null, passed));
  });

  it('says nothing when no check failed, and of work that left no change', () => {
    expect(mended(change({ checks: passed }))).toBeNull();
    expect(mended(change())).toBeNull();
    expect(mended({ ok: false, at, why: 'empty', detail: null })).toBeNull();
    expect(mended(undefined)).toBeNull();
  });
});

describe('second', () => {
  const when = '25 December 2026 at 09:40';
  const read = (more: object = {}) =>
    change({
      review: {
        read: true,
        at: '2026-12-25T09:40:00.000Z',
        by: 'agy',
        found: [],
        then: null,
        detail: null,
        ...more,
      },
    });
  const two = ['README.md: the link is wrong.', 'old.txt: nothing uses it.'];

  it('says who read the change, and that nothing must be corrected', () => {
    expect(second(read(), 'UTC')).toEqual({
      said: `A second model, Gemini through agy, read the change on ${when} and found nothing that must be corrected.`,
      found: [],
      open: false,
    });
  });

  it('calls it no second model when the tool that wrote the change read it again', () => {
    const start = `No second model could read the change. Claude Code, which wrote it, read it again in a job of its own on ${when}`;
    expect(second(read({ by: 'claude' }), 'UTC')?.said).toBe(
      `${start} and found nothing that must be corrected.`,
    );
    expect(second(read({ by: 'claude', found: two, then: 'fixed' }), 'UTC')?.said).toBe(
      `${start} and found 2 things to correct, listed below. Forge corrected its change after that. Nobody read the corrected change.`,
    );
  });

  it('lists what the reader found, and says what Forge did about it', () => {
    const start = `A second model, Gemini through agy, read the change on ${when} and found 2 things to correct, listed below.`;
    expect(second(read({ found: two }), 'UTC')).toEqual({ said: start, found: two, open: true });
    expect(second(read({ found: two, then: 'fixed' }), 'UTC')).toEqual({
      said: `${start} Forge corrected its change after that. Nobody read the corrected change.`,
      found: two,
      open: false,
    });
    const after = (then: string, detail: string | null = null) =>
      second(read({ found: two, then, detail }), 'UTC');
    expect(after('blocked')).toEqual({
      said: `${start} Forge was asked to correct them, and did not. Its reason is under this task.`,
      found: two,
      open: true,
    });
    expect(after('same')?.said).toBe(
      `${start} Forge was asked to correct them, and changed no file.`,
    );
    expect(after('later', 'claude: out of quota')?.said).toBe(
      `${start} No AI could correct them: "claude: out of quota". Try again later.`,
    );
    expect(after('failed', 'The disk is full.')?.said).toBe(
      `${start} Forge could not correct them: "The disk is full.".`,
    );
    expect(after('marks')?.said).toBe(
      `${start} Forge did not try to correct them, because a background service was switched off or on while the checks ran. Look at the change first.`,
    );
  });

  it('says who read the corrected change, and lists what stands then', () => {
    const start = `A second model, Gemini through agy, read the change on ${when} and found 2 things to correct`;
    const later = '2026-12-25T09:50:00.000Z';
    const then50 = '25 December 2026 at 09:50';
    const after = (more: object) => second(read({ found: two, then: 'fixed', ...more }), 'UTC');
    const again = { read: true, at: later, by: 'agy', found: [] as string[] };

    expect(after({ again })).toEqual({
      said: `${start}, listed below. Forge corrected its change after that. Gemini through agy read the corrected change on ${then50} and found nothing that must be corrected.`,
      found: two,
      open: false,
    });
    expect(after({ again: { ...again, found: ['old.txt: still there.'] } })).toEqual({
      said: `${start}. Forge corrected its change after that. Gemini through agy read the corrected change on ${then50} and found one thing to correct, listed below.`,
      found: ['old.txt: still there.'],
      open: true,
    });
    expect(
      after({ again: { read: false, at: later, why: 'later', detail: 'claude: out of quota' } }),
    ).toEqual({
      said: `${start}, listed below. Forge corrected its change after that. No model could read the corrected change on ${then50}: "claude: out of quota".`,
      found: two,
      open: true,
    });
    expect(after({ left: [2] })).toEqual({
      said: `${start}, listed below. Forge corrected its change after that, and did not follow number 2. Its reason is under this task. Nobody read the corrected change.`,
      found: two,
      open: true,
    });
  });

  it('counts one thing as one', () => {
    expect(
      second(read({ found: ['README.md: the link is wrong.'], then: 'blocked' }), 'UTC')?.said,
    ).toBe(
      `A second model, Gemini through agy, read the change on ${when} and found one thing to correct, listed below. Forge was asked to correct it, and did not. Its reason is under this task.`,
    );
  });

  it('says so when nobody could read the change', () => {
    const none = (why: string, detail: string | null) =>
      second(
        change({ review: { read: false, at: '2026-12-25T09:40:00.000Z', why, detail } }),
        'UTC',
      );
    expect(none('later', 'claude: out of quota')).toEqual({
      said: `No second model could read the change on ${when}: "claude: out of quota". Nobody has read it yet.`,
      found: [],
      open: true,
    });
    expect(none('failed', null)?.said).toBe(
      `The second reading of the change failed on ${when}. Nobody has read it yet.`,
    );
  });

  it('says nothing when no reading was asked for', () => {
    expect(second(change(), 'UTC')).toBeNull();
    expect(second({ ok: false, at, why: 'empty', detail: null }, 'UTC')).toBeNull();
    expect(second(undefined)).toBeNull();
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
    // Letters without a shape that are no control characters: a selector, a joiner and a filler.
    expect(named('health\uFE0F\u034F\u3164.js')).toBe('health\\u{fe0f}\\u{34f}\\u{3164}.js');
  });
});

describe('plain', () => {
  it('keeps the lines of a text, and shows what cannot be seen in them', () => {
    expect(plain('+a\tb\n-c\r\n')).toBe('+a\tb\n-c\r\n');
    expect(plain('+if (admin\u202E) {\n')).toBe('+if (admin\\u{202e}) {\n');
    // A line end of an old Mac alone is no line end here.
    expect(plain('a\rb\u0000')).toBe('a\\u{d}b\\u{0}');
    // JavaScript ends a line at the first of these two, so what follows it is no comment.
    expect(plain('// fine\u2028run()\u2029')).toBe('// fine\\u{2028}run()\\u{2029}');
    expect(plain('a\u{E0155}\u3164b')).toBe('a\\u{e0155}\\u{3164}b');
    // After a sign it only gives the sign its colors, and that can be seen.
    expect(plain('+⚠\uFE0F Take care, 1\uFE0F')).toBe('+⚠\uFE0F Take care, 1\\u{fe0f}');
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

describe('marked', () => {
  it('tells the lines that were added and taken out from the rest, and leaves none out', () => {
    const text =
      'diff --git a/x.sql b/x.sql\n--- a/x.sql\n+++ b/x.sql\n@@ -1,3 +1,3 @@\n same\n--- old\n+++ new\n';

    expect(marked(text)).toEqual([
      { text: 'diff --git a/x.sql b/x.sql', kind: 'head' },
      { text: '--- a/x.sql', kind: 'head' },
      { text: '+++ b/x.sql', kind: 'head' },
      { text: '@@ -1,3 +1,3 @@', kind: 'head' },
      { text: ' same', kind: 'same' },
      // Under the first @@ these are lines of the file, and not its names.
      { text: '--- old', kind: 'removed' },
      { text: '+++ new', kind: 'added' },
    ]);
  });

  it('shows what cannot be seen in a line', () => {
    expect(marked('@@ -1 +1 @@\n+if (admin\u202E) {\n')[1]).toEqual({
      text: '+if (admin\\u{202e}) {',
      kind: 'added',
    });
  });
});

describe('next', () => {
  const project = { repo: 'https://github.com/owner/thing' };
  const push = { ok: true, at, commit: 'a'.repeat(40), base: 'main' };
  const step = (forged?: Forged, on: number | null = null, more: object = {}) =>
    next({ id: 4, auto: true, ...(forged && { forged }), ...more }, project, on);

  it('is the first thing that fits', () => {
    expect(step(change({ pushed: push }), 4)).toEqual({ act: 'wait', text: 'Forge is at work…' });
    expect(step(change({ pushed: push }))).toEqual({
      act: 'pull',
      text: 'Open the pull request page',
    });
    expect(step(change({ pushed: push, opened: { ok: true, at, number: 12 } }))?.text).toBe(
      'Open pull request 12',
    );
    expect(step(change())).toEqual({ act: 'push', text: 'Commit and push the branch' });
    expect(step()).toEqual({ act: 'code', text: 'Run Forge on this' });
    expect(step(left('blocked'))).toEqual({ act: 'code', text: 'Run Forge on this' });
  });

  it('has Forge work again when the change is on the main branch', () => {
    const released = {
      ok: true,
      at,
      commit: 'a',
      base: 'main',
      url: 'https://a.example',
      test: 'held',
    };
    expect(step(change({ pushed: push, released }))).toEqual({
      act: 'code',
      text: 'Re-run Forge',
    });
  });

  it('is nothing for a task that Forge cannot do, and still the push of a closed one', () => {
    const closed = { at, as: 'done' };
    expect(step(undefined, null, { auto: false })).toBeNull();
    expect(step(undefined, null, { closed })).toBeNull();
    expect(step(change(), null, { closed })?.act).toBe('push');
  });
});

describe('stopped', () => {
  it('says why Forge cannot begin: no AI is ready, or GritShip reads the project', () => {
    const ai = (models: object | null) => ({ models }) as AiState;
    expect(stopped(ai({}), false)).toBeNull();
    expect(stopped(ai({}), true)).toBe('Forge waits while GritShip reads the project.');
    expect(stopped(ai({}), true, 'beacon')).toBe('Beacon waits while GritShip reads the project.');
    expect(stopped(ai(null), true)).toContain('AI');
    expect(stopped(ai(null), true)).not.toContain('Forge waits');
  });
});

describe('Beacon content wording', () => {
  it('names Beacon for offers, kind refusals, and Beacon outcomes', () => {
    expect(offer({ id: 2 }, null, 'beacon')).toBe('Run Beacon on this');
    expect(offer({ id: 2 }, 2, 'beacon')).toBe('Beacon is at work…');
    expect(refusal('kind', null, 'forge')).toBe(
      'This is a content task. Beacon handles content tasks, not Forge.',
    );
    expect(refusal('kind', null, 'beacon')).toBe(
      'This is a code task. Forge handles code tasks, not Beacon.',
    );
    expect(
      outcome({ ok: false, worker: 'beacon', at, why: 'blocked', detail: null }, 'UTC'),
    ).toContain('Beacon left the files as they are');
  });
});

it('keeps empty and unfinished test runs out of the task check verdict and regression list', () => {
  const at = '2026-12-28T04:00:00.000Z';
  const check: Extract<Checks, { ran: true }> = {
    ran: true,
    at,
    left: [],
    steps: [
      { name: 'test', ok: true, secs: 1, out: null, empty: true, regressions: ['sample.test.ts'] },
    ],
  };
  expect(verdict(check)).toContain('No tests ran');
  expect(amiss(check)).toBe(true);
  expect(rows(check)).toEqual([{ name: 'test', said: 'no tests ran', state: 'left' }]);
  expect(verdict({ ...check, steps: [], left: ['build'] })).toContain('incomplete');
  expect(
    verdict({ ...check, steps: [], workflow: { fingerprint: 'x', status: 'failed' } }),
  ).toContain('workflow failed');
});
