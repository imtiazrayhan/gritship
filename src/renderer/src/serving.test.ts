import { describe, expect, it } from 'vitest';
import type { Listed, Ran, Subject, Unlisted } from '../../shared/board';
import type { Unfetched } from '../../shared/mail';
import { ABOUT, lookedUp, READS, unconnected } from './serving';

const ran = (more: Partial<Record<Subject, Listed>> = {}): Ran => ({
  ok: true,
  at: '2026-12-25T10:02:00.000Z',
  by: 'claude',
  added: 1,
  summary: 'One thing.',
  ...more,
});
const got = (got: number, more = 0): Listed => ({ ok: true, got, more });
const no = (why: Unlisted, tool: string | null = 'gh'): Listed => ({ ok: false, why, tool });

describe('what the screen says of the switch of GitHub', () => {
  it('names what is run, what is read, where it goes, and that a task of an issue waits', () => {
    const said = ABOUT.github.join(' ');

    for (const part of [
      'GritShip runs gh, the command-line tool of GitHub, before a run of Radar.',
      'the sign-in that it has on this Mac',
      'changes nothing',
      'the runs of GitHub Actions that failed on the main branch in the last 14 days',
      'the open Dependabot alerts',
      'the 20 newest open issues',
      'goes to the vendor of the AI tool',
      'Anybody can write an issue. So each task from a run that got issues waits for you: Helm never gives it to Forge.',
    ]) {
      expect(said).toContain(part);
    }
    expect(READS.github).toContain('Forge begins on it only when you press its button.');
  });
});

describe('what the screen says of the switch of Gmail', () => {
  it('names what is read, what names the product, where it goes, who gets none, and that a task waits', () => {
    const said = ABOUT.gmail.join(' ');

    for (const part of [
      'when you choose for that agent that it reads Gmail',
      'looks in the inbox for mails of the last 14 days that name the product',
      'the 10 newest of them: of each who it is from, the subject, the date and the start of the text',
      'when the name of this project, or the host of its site, is in the subject or in the text',
      'The addresses that a mail came from and went to do not count.',
      'marks no mail as read, moves and deletes nothing, and fetches no attachment',
      'Antigravity (agy) keeps a record of each job on this Mac',
      'go to the vendor of the AI tool',
      'Anybody can write a mail. So each task from a run that got mails waits for you: Helm never gives it to Forge.',
      'Radar, Beacon and Signal get no mail.',
    ]) {
      expect(said).toContain(part);
    }
    expect(READS.gmail).toContain('They go to the vendor of the AI tool with its request.');
    expect(READS.gmail).toContain('waits for you: Helm never gives it to Forge.');
  });

  it('says where Gmail is connected while it is not, whether the switch is on or off', () => {
    for (const on of [true, false]) {
      expect(unconnected(on)).toContain(
        'Go back to the AI tools and connect it in the part "Mail"',
      );
    }
  });
});

describe('lookedUp', () => {
  it('says in one line for each thing what the agent got', () => {
    const all = { issues: got(20), alerts: got(1), runs: got(3, 4), advisories: got(2) };

    expect(lookedUp(ran(all), 'Radar')).toEqual([
      'Radar got 2 security advisories about the packages of the lockfile.',
      'Radar got 3 failed runs from GitHub. gh named 4 more, which Radar did not get.',
      'Radar got one open Dependabot alert from GitHub.',
      'Radar got 20 open issues from GitHub.',
    ]);
    expect(lookedUp(ran({ issues: got(1) }), 'This agent')).toEqual([
      'This agent got one open issue from GitHub.',
    ]);
  });

  it('says that there is nothing, which is good news and not a fault', () => {
    expect(lookedUp(ran({ runs: got(0), alerts: got(0), issues: got(0) }), 'Radar')).toEqual([
      'GitHub Actions had no failed run on the main branch in the last 14 days. GritShip counts the runs that a push, a schedule or a person with access started.',
      'The repo has no open Dependabot alert.',
      'The repo has no open issue.',
    ]);
  });

  it('says for every reason why there is no list', () => {
    const said = (why: Unlisted, name: 'runs' | 'alerts' | 'issues' = 'runs') =>
      lookedUp(ran({ [name]: no(why) }), 'Radar')[0];
    const start = 'Radar got no list of failed runs. ';

    expect(said('tools')).toBe(
      start + 'GritShip found no gh, the command-line tool of GitHub, on this Mac.',
    );
    expect(said('signin')).toBe(
      start + 'gh has no sign-in to GitHub. To sign it in, run this in the Terminal: gh auth login',
    );
    expect(said('access')).toBe(start + 'GitHub did not let the sign-in of gh read them.');
    expect(said('access', 'alerts')).toBe(
      'Radar got no list of open Dependabot alerts. GitHub did not let the sign-in of gh read them. It shows alerts only to an account that may change the repo.',
    );
    expect(said('off')).toBe(start + 'GitHub Actions is switched off for the repo.');
    expect(said('off', 'alerts')).toContain('Dependabot alerts are switched off for the repo.');
    expect(said('off', 'issues')).toContain('Issues are switched off for the repo.');
    expect(said('offline')).toBe(start + 'gh could not reach GitHub.');
    expect(said('late')).toBe(start + 'gh did not finish within a minute.');
    expect(said('unreadable')).toBe(start + 'GritShip could not read a list in what gh printed.');
    // The last one is a reason that only mail has. It can be in a file that was changed by hand.
    for (const why of ['failed', 'lockfile', 'broken', 'refused', 'locked'] as const) {
      expect(said(why)).toBe(start + 'gh ended without a list, and GritShip cannot tell why.');
    }
  });

  it('says how many mails an agent got from Gmail', () => {
    const said = (list: Listed) => lookedUp(ran({ mails: list }), 'This agent');

    expect(said(got(10))).toEqual(['This agent got 10 mails from Gmail.']);
    expect(said(got(1))).toEqual(['This agent got one mail from Gmail.']);
    expect(said(got(0))).toEqual(['No mail of the last 14 days in the inbox names the product.']);
    // After what came from GitHub, each on a line of its own.
    expect(lookedUp(ran({ mails: got(2), issues: got(1) }), 'This agent')).toEqual([
      'This agent got one open issue from GitHub.',
      'This agent got 2 mails from Gmail.',
    ]);
  });

  it('says for every reason why an agent got no mail, and names gh in none', () => {
    const said: Record<Unfetched, string> = {
      none: 'Gmail is not connected any more.',
      terms: 'GritShip had no word to look for',
      locked: 'GritShip could not read the app password. The key for it is in your keychain.',
      signin: 'Gmail did not take the app password.',
      imap: 'Google says that IMAP is switched off for this account.',
      limit: 'Google gives no mail to GritShip now.',
      offline: 'GritShip got no connection to Gmail.',
      late: 'Gmail did not finish within half a minute.',
      certificate: 'The connection did not prove that it leads to Gmail',
      failed: 'GritShip could not read the inbox, and cannot tell why.',
    };
    const line = (why: Unlisted) =>
      lookedUp(ran({ mails: no(why, null) }), 'This agent').join('\n');
    for (const [why, words] of Object.entries(said)) {
      expect(line(why as Unfetched)).toContain(`This agent got no mail. ${words}`);
      expect(line(why as Unfetched)).not.toMatch(/\bgh\b/);
    }
    // A reason of a tool can only be in a file that was changed by hand.
    expect(line('tools')).toBe(`This agent got no mail. ${said.failed}`);
  });

  it('says nothing when nobody looked anything up, and nothing of a run that failed', () => {
    expect(lookedUp(ran(), 'Radar')).toEqual([]);
    expect(lookedUp(null, 'Radar')).toEqual([]);
    expect(lookedUp(undefined, 'Radar')).toEqual([]);
    const failed: Ran = { ok: false, at: ran().at, why: 'later', detail: null };
    expect(lookedUp(failed, 'Radar')).toEqual([]);
  });
});
