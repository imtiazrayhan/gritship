import { describe, expect, it } from 'vitest';
import type { Forge } from '../shared/forge';
import { endings, kept, question, riskOf, type Risk } from './quit';

const push: Risk = { project: 'thing', who: 'Forge', task: 7, what: 'push' };
const release: Risk = { project: 'shop', who: 'Beacon', task: 3, what: 'release' };

describe('riskOf', () => {
  it('names the work that a quit breaks off for good: a push, and the watch of a release', () => {
    const at = (step: Forge['step']) => riskOf('thing', 'Forge', { task: 7, step })?.what ?? null;

    expect(at('push')).toBe('push');
    expect(at('release')).toBe('release');
    // The script of the owner tests the live site, and the release is undone when it fails.
    expect(at('trial')).toBe('release');
    // All of this can be begun again.
    for (const step of ['code', 'checks', 'fix', 'read', 'open', null] as const) {
      expect(at(step), String(step)).toBeNull();
    }
  });

  it('names nothing while the agent has no task', () => {
    expect(riskOf('thing', 'Forge', { task: null, step: null })).toBeNull();
  });
});

describe('endings', () => {
  it('ends what is asked at a logout, and nothing that is asked after one that was called off', () => {
    const ending = endings();
    const open = ending.signal();
    expect(open.aborted).toBe(false);

    ending.now();

    expect(open.aborted).toBe(true);
    // Electron answers a question with a signal that has ended before anybody sees it.
    const later = ending.signal();
    expect(later.aborted).toBe(false);
    ending.now();
    expect(later.aborted).toBe(true);
  });
});

describe('question', () => {
  it('is not asked when nothing is lost', () => {
    expect(question([])).toBeNull();
  });

  it('says what goes on and what is lost', () => {
    expect(question([push])).toMatchObject({
      message: 'Forge is pushing the change of task 7 in thing to GitHub.',
      detail: 'If you quit now, the push ends, and you have to start it again.',
    });
    expect(question([release])).toMatchObject({
      message: 'Beacon is releasing the change of task 3 in shop.',
      detail: 'If you quit now and the live site fails, GritShip does not undo the release.',
    });
  });

  it('says each thing once when there is more than one', () => {
    const asked = question([release, push, { ...push, project: 'other', task: 1 }]);

    expect(asked?.message.split('\n')).toHaveLength(3);
    expect(asked?.detail.split('\n')).toHaveLength(2);
  });

  it('keeps GritShip open for the return key and for Escape', () => {
    const asked = question([push]);

    expect(asked?.buttons[asked.defaultId]).toBe('Keep GritShip open');
    expect(asked?.buttons[asked.cancelId]).toBe('Keep GritShip open');
    expect(asked?.buttons[0]).toBe('Quit GritShip');
  });
});

describe('kept', () => {
  it('says why a project stays for now', () => {
    expect(kept([release])).toBe(
      'Beacon is releasing the change of task 3 in shop. Remove the project when that is done.',
    );
    expect(kept([])).toBeNull();
  });
});
