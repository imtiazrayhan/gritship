import { describe, expect, it } from 'vitest';
import type { AiState } from '../../shared/ai';
import type { Project, Refusal } from '../../shared/project';
import { facts, next, problem } from './adding';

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
      'taken',
      'access',
      'offline',
      'silent',
      'busy',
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

  it('names the project that is there already, and the folder that is in the way', () => {
    expect(problem('exists', 'thing').text).toBe('This project is here already, as "thing".');
    expect(problem('taken', '~/.gritship/projects/thing').text).toBe(
      'A folder is in the way: ~/.gritship/projects/thing. Move it away, then try again.',
    );
  });

  it('names the website that gave no answer', () => {
    expect(problem('silent', 'exmaple.com').text).toBe(
      'No answer from exmaple.com. Check the address and your internet connection.',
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
});

describe('next', () => {
  it('says nothing before there is a project', () => {
    expect(next([], ai(true))).toEqual([]);
  });

  it('says what comes after a project', () => {
    expect(next([code], ai(true))).toEqual([
      'Next, GritShip reads each project and suggests agents for it. That step is not built yet.',
    ]);
  });

  it('warns that a website cannot be read without Claude Code', () => {
    const warning = /agy cannot read the web.*only when Claude Code is connected/;

    expect(next([code, site], ai(false))[1]).toMatch(warning);
    expect(next([site], ai(true))).toHaveLength(1);
    expect(next([code], ai(false))).toHaveLength(1);
  });
});
