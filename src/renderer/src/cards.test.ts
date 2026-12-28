import { describe, expect, it } from 'vitest';
import type { AgyState, AiState, ClaudeState } from '../../shared/ai';
import { agyCard, claudeCard, LEAD, outlook, turns } from './cards';

const claude = (over: Partial<ClaudeState> = {}): ClaudeState => ({
  version: '2.1.358',
  current: true,
  signedIn: true,
  plan: 'max',
  said: null,
  ready: true,
  ...over,
});

const agy = (over: Partial<AgyState> = {}): AgyState => ({
  version: '1.6.4',
  signedIn: true,
  said: null,
  limits: true,
  limitsWhy: null,
  ready: true,
  ...over,
});

const values = (card: { rows: { value: string }[] }) => card.rows.map((row) => row.value);

describe('claudeCard', () => {
  it('asks for nothing when Claude Code is ready', () => {
    const card = claudeCard(claude());

    expect(card).toMatchObject({ ready: true, todo: null, command: null, test: false });
    expect(values(card)).toEqual(['Version 2.1.358', 'Yes, on the max plan']);
    expect(card.rows.every((row) => row.ok)).toBe(true);
  });

  it('says how much of the weekly limit its last job found used, and when that limit starts again', () => {
    const week = { used: 55, resets: '2026-12-27T02:00:00.000Z' };

    const card = claudeCard(claude({ week }), 'UTC');

    expect(card.rows.at(-1)).toEqual({
      label: 'Weekly limit',
      value: '55% used at its last job, resets Sunday at 02:00',
      ok: true,
    });
    expect(card).toMatchObject({ ready: true, todo: null });
  });

  it('has no row for the limit while no job has brought one', () => {
    for (const week of [null, undefined]) {
      expect(claudeCard(claude({ week })).rows.map((row) => row.label)).toEqual([
        'Installed',
        'Signed in',
      ]);
    }
  });

  it('marks a weekly limit that is used up', () => {
    const card = claudeCard(claude({ week: { used: 100, resets: null } }));

    expect(card.rows.at(-1)).toEqual({
      label: 'Weekly limit',
      value: '100% used at its last job',
      ok: false,
    });
  });

  it('names no plan when Claude Code reported none', () => {
    expect(values(claudeCard(claude({ plan: null })))).toEqual(['Version 2.1.358', 'Yes']);
  });

  it('says where to get Claude Code when it is not installed', () => {
    const none = { version: null, current: false, signedIn: null, plan: null, ready: false };
    const card = claudeCard(claude(none));

    expect(values(card)).toEqual(['No']);
    expect(card.todo).toMatch(/Install Claude Code from claude\.com\/claude-code/);
    expect(card.command).toBeNull();
  });

  it('asks for an update before a sign-in when the version is too old', () => {
    const card = claudeCard(claude({ current: false, signedIn: false, ready: false }));

    expect(card.todo).toMatch(/Update Claude Code/);
    expect(card.command).toBe('claude update');
    expect(card.rows[0]).toMatchObject({ value: 'Version 2.1.358', ok: false });
  });

  it('gives the command to sign in', () => {
    const card = claudeCard(claude({ signedIn: false, plan: null, ready: false }));

    expect(values(card)).toEqual(['Version 2.1.358', 'No']);
    expect(card.todo).toMatch(/Sign in with your Claude plan/);
    expect(card.command).toBe('claude auth login');
  });

  it('passes on the words of Claude Code when its answer was not clear', () => {
    const unclear = claude({ signedIn: null, plan: null, said: 'Error: no answer', ready: false });
    const silent = claude({ signedIn: null, plan: null, said: null, ready: false });

    expect(claudeCard(unclear).todo).toMatch(/did not say whether you are signed in: "Error: no/);
    expect(claudeCard(silent).todo).toMatch(
      /did not say whether you are signed in\. Check again\. If the answer stays/,
    );
    expect(values(claudeCard(unclear))).toContain('No clear answer');
    expect(claudeCard(unclear).command).toBe('claude auth login');
  });
});

describe('agyCard', () => {
  it('asks for nothing when agy is ready', () => {
    const card = agyCard(agy());

    expect(card).toMatchObject({ ready: true, todo: null, command: null, test: false });
    expect(values(card)).toEqual(['Version 1.6.4', 'Yes', 'Passed']);
  });

  it('says how much of the weekly limit for Gemini is used now', () => {
    const week = { used: 18, resets: '2026-12-27T09:30:41.000Z' };

    expect(agyCard(agy({ week }), 'UTC').rows.at(-1)).toEqual({
      label: 'Weekly limit',
      value: '18% used, resets Sunday at 09:30',
      ok: true,
    });
    expect(agyCard(agy({ week: { used: 100, resets: null } })).rows.at(-1)).toEqual({
      label: 'Weekly limit',
      value: '100% used',
      ok: false,
    });
    expect(agyCard(agy({ week: null })).rows.map((row) => row.label)).not.toContain('Weekly limit');
  });

  it('says that agy is not installed', () => {
    const card = agyCard(agy({ version: null, signedIn: null, limits: null, ready: false }));

    expect(values(card)).toEqual(['No']);
    expect(card.todo).toMatch(/Install Antigravity/);
    expect(card.test).toBe(false);
  });

  it('gives the command to sign in, and offers no test before that', () => {
    const card = agyCard(agy({ signedIn: false, limits: null, ready: false }));

    expect(card.command).toBe('agy login');
    expect(card.test).toBe(false);
    expect(values(card)).toEqual(['Version 1.6.4', 'No', 'Not run yet']);
  });

  it('passes on the words of agy when its answer was not clear, and offers no test', () => {
    const said = 'Error: could not reach the server';
    const card = agyCard(agy({ signedIn: null, said, limits: null, ready: false }));

    expect(card.todo).toBe(
      'agy did not say whether you are signed in: "Error: could not reach the server". Check again. If the answer stays the same, sign in in Terminal.',
    );
    expect(card.command).toBe('agy login');
    expect(card.test).toBe(false);
  });

  it('offers the test to a version that has not run it, and says what it costs', () => {
    const card = agyCard(agy({ limits: null, ready: false }));

    expect(card.test).toBe(true);
    expect(card.todo).toMatch(/six small jobs on your Google plan/);
    expect(card.command).toBeNull();
  });

  it('says why the test could not run, and offers it again', () => {
    const why = 'agy failed: RESOURCE_EXHAUSTED';
    const card = agyCard(agy({ limits: null, limitsWhy: why, ready: false }));

    expect(card.todo).toBe(`The test could not run: ${why}. You can run it again.`);
    expect(card.test).toBe(true);
  });

  it('offers no second test to a version that broke a limit', () => {
    const why = 'it read a file outside its folder';
    const card = agyCard(agy({ limits: false, limitsWhy: why, ready: false }));

    expect(card.test).toBe(false);
    expect(card.todo).toMatch(/broke a limit in the test: it read a file outside its folder\./);
    expect(values(card)).toContain('Failed');
  });
});

describe('outlook', () => {
  const state = (claudeReady: boolean, agyReady: boolean): AiState => ({
    claude: claude({ ready: claudeReady }),
    agy: agy({ ready: agyReady }),
    models: null,
  });

  it('lets nobody go on without an AI', () => {
    expect(outlook(state(false, false))).toEqual({
      canContinue: false,
      note: 'Connect one tool to go on.',
    });
  });

  it('lets the user go on with one tool, and says what that means', () => {
    expect(outlook(state(true, false))).toMatchObject({ canContinue: true });
    expect(outlook(state(true, false)).note).toMatch(/Claude Code does all the work/);
    expect(outlook(state(false, true))).toMatchObject({ canContinue: true });
    expect(outlook(state(false, true)).note).toMatch(/Jobs that need the web.*wait/);
    // The known faults of packages come from the registry, with no AI, so they are no such job.
    expect(outlook(state(false, true)).note).toMatch(/such as a run of Signal/);
  });

  it('says who goes first with both tools', () => {
    expect(outlook(state(true, true)).note).toMatch(/Gemini goes first/);
    // The table on the same screen says so too.
    expect(outlook(state(true, true)).note).toContain('Code review goes to Claude Code first.');
  });
});

describe('LEAD', () => {
  it('says on whose plan the agents work, and that GritShip sees no sign-in', () => {
    expect(LEAD).toContain('on your own plan');
    expect(LEAD).toContain('It never sees your sign-in.');
  });
});

describe('turns', () => {
  it('shows the one low-cost model for Mailbox replies and no fallback', () => {
    const replies = (quick: string[]) =>
      turns({ quick, board: [], coder: [], reviewer: [] }).find(
        (row) => row.work === 'Mailbox replies',
      );
    expect(replies(['codex', 'claude-haiku-5-5', 'gemini-helium-low'])).toMatchObject({
      first: 'claude-haiku-5-5',
      then: '',
    });
    expect(replies(['codex'])).toMatchObject({ first: 'Unavailable', then: '' });
  });

  it('names the model that is asked first, and apart from it the ones that take over', () => {
    expect(turns({ board: ['a', 'b'], coder: ['c'], reviewer: ['d', 'e', 'f'] })).toEqual([
      { work: 'Finding work', first: 'a', then: 'b' },
      { work: 'Writing changes', first: 'c', then: '' },
      { work: 'Code review', first: 'd', then: 'e, then f' },
    ]);
  });
});
