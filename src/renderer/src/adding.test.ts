import { describe, expect, it } from 'vitest';
import type { AiState } from '../../shared/ai';
import type { Project, Refusal } from '../../shared/project';
import { dated, facts, GONE, LEAD, next, problem, unseen, where } from './adding';
import { trouble } from './reading';

const ai = (claudeReady: boolean): AiState => ({
  claude: {
    version: '2.1.358',
    current: true,
    signedIn: claudeReady,
    plan: null,
    said: null,
    ready: claudeReady,
  },
  agy: { version: '1.6.4', signedIn: true, said: null, limits: true, limitsWhy: null, ready: true },
  models: null,
});

const code: Project = {
  name: 'thing',
  folder: '~/.gritship/projects/thing',
  repo: 'https://github.com/Owner/Thing',
  site: null,
};
const site: Project = {
  name: 'example.com',
  folder: '~/.gritship/projects/example.com',
  repo: null,
  site: 'https://www.example.com/shop/',
};

describe('problem', () => {
  it('has words for every reason', () => {
    const reasons: Refusal[] = [
      'link',
      'account',
      'host',
      'exists',
      'shared-folder',
      'taken',
      'access',
      'empty',
      'offline',
      'silent',
      'busy',
      'space',
      'failed',
    ];

    for (const why of reasons) {
      expect(problem(why, null).text, why).toMatch(/\w.*\.$/);
      expect(problem(why, null).text, why).not.toMatch(/null|undefined/);
    }
  });

  it('shows two links that work when the link was none', () => {
    expect(problem('link', null)).toEqual({
      text: 'This is not a link to a GitHub repo or to a website. Two links that work: github.com/you/your-repo and yoursite.com.',
      command: null,
    });
  });

  it('gives the command to sign in to GitHub only when GitHub closed the door', () => {
    expect(problem('access', null).command).toBe('gh auth login');
    expect(problem('access', null).text).toMatch(
      /Check the link\. If the repo is private, sign in/,
    );
    for (const why of ['link', 'offline', 'silent', 'failed', 'exists'] as const) {
      expect(problem(why, 'x').command, why).toBeNull();
    }
  });

  it('asks for a first commit when the repo is empty', () => {
    expect(problem('empty', null)).toEqual({
      text: 'This repo is empty. Push your first commit to GitHub, then add the project again.',
      command: null,
    });
  });

  it('names the project that is there already, and the folder that is in the way', () => {
    expect(problem('exists', 'thing').text).toBe('This project is here already, as "thing".');
    expect(problem('taken', '~/.gritship/projects/thing').text).toBe(
      'A folder is in the way: ~/.gritship/projects/thing. Move it away, then try again.',
    );
  });

  it('directs the user to the existing project when two addresses share a folder', () => {
    expect(problem('shared-folder', 'example.com').text).toBe(
      'Both addresses use the same project folder. Leave it in place and open "example.com" in All projects.',
    );
  });

  it('names the website that gave no answer', () => {
    expect(problem('silent', 'exmaple.com').text).toBe(
      'No answer from exmaple.com. Check the address and your internet connection.',
    );
  });

  it('says what to do when the disk is almost full', () => {
    expect(problem('space', null).text).toBe(
      'Less than 2 GB is free on this Mac. Free some space, then try again.',
    );
  });

  it('passes on the words of a program that failed', () => {
    expect(problem('failed', 'fatal: early EOF').text).toBe(
      'That did not work: "fatal: early EOF". Try again.',
    );
    expect(problem('failed', null).text).toBe('That did not work. Try again.');
  });
});

describe('facts', () => {
  it('shows the repo by owner and name, and where the project is kept', () => {
    expect(facts(code)).toEqual([
      { label: 'GitHub repo', value: 'Owner/Thing' },
      { label: 'Folder', value: '~/.gritship/projects/thing' },
    ]);
  });

  it('shows the website without its technical parts', () => {
    expect(facts(site)).toEqual([
      { label: 'Website', value: 'www.example.com/shop' },
      { label: 'Folder', value: '~/.gritship/projects/example.com' },
    ]);
  });

  it('shows both when a project has both', () => {
    const both = { ...code, site: 'http://example.com/' };

    expect(facts(both).map((fact) => fact.label)).toEqual(['GitHub repo', 'Website', 'Folder']);
    expect(facts(both)[1]?.value).toBe('example.com');
  });

  it('shows the day on which a project was added, when its folder says that', () => {
    const late = { ...code, added: '2026-12-11T23:10:00.000Z' };

    expect(facts(late, 'UTC').at(-1)).toEqual({ label: 'Added', value: '11 December 2026' });
    expect(facts(late, 'Asia/Dhaka').at(-1)?.value).toBe('12 December 2026');
    expect(dated('2026-01-02T12:00:00.000Z', 'UTC')).toBe('2 January 2026');
  });
});

describe('where', () => {
  it('says in one line where the code of a project is, or that it has none', () => {
    expect(where(code)).toBe('github.com/Owner/Thing');
    expect(where({ ...code, site: 'https://example.com/' })).toBe('github.com/Owner/Thing');
    expect(where(site)).toBe('A website without a repo');
  });
});

describe('unseen', () => {
  it('names the project that GritShip could not look at, and passes on why', () => {
    expect(unseen('thing', 'No such file.')).toBe(
      'GritShip could not look at the project "thing": No such file.',
    );
  });
});

describe('GONE', () => {
  it('is said on the screen of the projects, so it sends nobody there', () => {
    expect(GONE).toBe('This project is not in the folder of GritShip any more.');
    expect(trouble('unknown', null)).toBe(`${GONE} Go back to the projects.`);
  });
});

describe('LEAD', () => {
  it('says before a link is given that the folder of the user is not touched', () => {
    expect(LEAD).toContain("A repo is cloned into a folder of GritShip's own");
    expect(LEAD).toContain('Your own working folder is not touched.');
  });
});

describe('next', () => {
  it('warns that a website cannot be read without Claude Code', () => {
    const warning = /agy cannot read the web.*only when Claude Code is connected/;

    expect(next([code, site], ai(false))).toEqual([expect.stringMatching(warning)]);
    expect(next([site], ai(true))).toEqual([]);
    expect(next([code], ai(false))).toEqual([]);
    expect(next([], ai(false))).toEqual([]);
  });
});
