import { describe, expect, it } from 'vitest';
import type { AiState } from '../../shared/ai';
import type { Profile, Unread } from '../../shared/profile';
import type { Project } from '../../shared/project';
import { AGAIN, blocked, BUILT, byline, promise, READING, trouble } from './reading';

const ai = (claudeReady: boolean, agyReady: boolean): AiState => ({
  claude: {
    version: '2.1.358',
    current: true,
    signedIn: claudeReady,
    plan: null,
    said: null,
    ready: claudeReady,
  },
  agy: {
    version: '1.6.4',
    signedIn: agyReady,
    said: null,
    limits: agyReady,
    limitsWhy: null,
    ready: agyReady,
  },
  models:
    claudeReady || agyReady
      ? { board: ['a-model'], coder: ['a-model'], reviewer: ['a-model'] }
      : null,
});

const code: Project = {
  name: 'thing',
  folder: '~/.gritship/projects/thing',
  repo: 'https://github.com/owner/thing',
  site: null,
};
const site: Project = {
  name: 'example.com',
  folder: '~/.gritship/projects/example.com',
  repo: null,
  site: 'https://www.example.com/shop',
};

const profile: Profile = {
  about: 'A tool.',
  audience: 'Someone.',
  stack: [],
  agents: [],
  read: '2026-12-24T12:00:00.000Z',
  by: 'claude',
  corrected: false,
};

describe('blocked', () => {
  it('lets a code project be read by whichever tool is ready', () => {
    expect(blocked(code, ai(true, true))).toBeNull();
    expect(blocked(code, ai(true, false))).toBeNull();
    expect(blocked(code, ai(false, true))).toBeNull();
  });

  it('lets a website be read only when Claude Code is ready', () => {
    expect(blocked(site, ai(true, false))).toBeNull();
    expect(blocked(site, ai(false, true))).toBe(
      'Only Claude Code can read a website, and Claude Code is not ready. agy cannot read the web when it runs by itself.',
    );
  });

  it('lets nothing be read while no tool is ready', () => {
    const words = 'No AI tool is ready. Open the AI tools in Settings and connect one.';

    expect(blocked(code, ai(false, false))).toBe(words);
    expect(blocked(site, ai(false, false))).toBe(words);
  });
});

describe('promise', () => {
  it('says that the newest state of a repo is fetched and only read', () => {
    expect(promise(code, false)).toBe(
      'GritShip fetches the newest state of the repo, and an AI reads its files. It changes no file and runs no command of the repo. The reading works on your AI plan and can take a few minutes.',
    );
  });

  it('says that a website is read by Claude Code, and no other site with it', () => {
    expect(promise(site, false)).toBe(
      'Claude Code reads pages of this website, and of no other site. The reading works on your Claude plan and can take a few minutes.',
    );
  });

  it('warns before a second reading that it replaces the words of the user', () => {
    const warning = ' A new reading replaces what is here, and your own words with it.';

    expect(promise(code, true)).toBe(promise(code, false) + warning);
    expect(promise(site, true)).toBe(promise(site, false) + warning);
  });
});

describe('AGAIN', () => {
  it('says beside the button that a new reading takes the words of the user away', () => {
    expect(AGAIN).toBe('"Read again" replaces these words, also the ones that you wrote.');
  });
});

describe('READING', () => {
  it('tells the user that nobody has to wait on the screen', () => {
    expect(READING).toBe(
      'Reading the project. This can take a few minutes. You can leave this screen, and the reading goes on.',
    );
  });
});

describe('BUILT', () => {
  it('says under the suggested agents which of them work now, and names no place', () => {
    expect(BUILT).toBe(
      'Of these four, Radar works, and Forge changes code for a task when you ask it to or when you let Helm give it tasks. Helm leads them. Beacon finds search improvements. Signal finds people and drafts an email for each. Both work when you ask them to or when you let Helm start them.',
    );
  });
});

describe('trouble', () => {
  it('has words for every reason', () => {
    const reasons: Unread[] = ['unknown', 'ai', 'web', 'fetch', 'later', 'empty', 'failed'];

    for (const why of reasons) expect(trouble(why, null).length).toBeGreaterThan(20);
    expect(new Set(reasons.map((why) => trouble(why, null))).size).toBe(reasons.length);
  });

  it('quotes what the tools said, and leaves the quote out when there is none', () => {
    expect(trouble('later', 'out of quota')).toBe(
      'No AI could read the project now: "out of quota". Try again later.',
    );
    expect(trouble('later', null)).toBe('No AI could read the project now. Try again later.');
    expect(trouble('failed', 'boom')).toBe('That did not work: "boom". Try again.');
    expect(trouble('failed', null)).toBe('That did not work. Try again.');
  });

  it('says what to check when the repo could not be fetched', () => {
    expect(trouble('fetch', 'fatal: no route')).toBe(
      'The newest state of the repo could not be fetched: "fatal: no route". Check your internet connection and this Mac\'s sign-in to GitHub, then try again.',
    );
    expect(trouble('fetch', null)).toBe(
      "The newest state of the repo could not be fetched. Check your internet connection and this Mac's sign-in to GitHub, then try again.",
    );
  });

  it('tells the user what to do about an empty description', () => {
    expect(trouble('empty', null)).toBe(
      'Say what the product is. The description cannot be empty.',
    );
  });
});

describe('byline', () => {
  it('names the tool that read the project, and the day', () => {
    expect(byline(profile, 'UTC')).toBe('Claude Code read this project on 24 December 2026.');
    expect(byline({ ...profile, by: 'agy' }, 'UTC')).toBe(
      'Gemini, through agy, read this project on 24 December 2026.',
    );
  });

  it('gives the day in the time zone that it is asked for', () => {
    const late = { ...profile, read: '2026-12-24T23:30:00.000Z' };

    expect(byline(late, 'UTC')).toContain('24 December');
    expect(byline(late, 'Asia/Dhaka')).toContain('25 December');
  });

  it('says when the words are no longer those of the reader', () => {
    expect(byline({ ...profile, corrected: true }, 'UTC')).toBe(
      'Claude Code read this project on 24 December 2026. You changed the description afterwards.',
    );
  });
});
