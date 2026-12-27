import type { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hashOf, routeOf, to } from '../renderer/src/route';
import {
  deliverNotice,
  held,
  HELD,
  shows,
  summarizeNote,
  summarizeRewatch,
  untriedNotice,
} from './notify';

const mac = vi.hoisted(() => ({ shown: [] as EventEmitter[] }));
vi.mock('electron', async () => {
  const { EventEmitter: Emitter } = await import('node:events');
  class Notification extends Emitter {
    static isSupported = () => true;
    show() {
      mac.shown.push(this);
    }
  }
  return { Notification };
});

const at = '2026-12-25T12:00:00.000Z';

describe('summarizeNote', () => {
  it('notifies when Forge opens a pull request', () => {
    expect(
      summarizeNote('my app', {
        did: 'ended',
        who: 'forge',
        at,
        task: 7,
        end: 'pushed',
        failed: null,
        pull: 14,
      }),
    ).toEqual({
      title: 'my app: PR #14 ready to review',
      body: 'Forge opened pull request #14 for task 7.',
      hash: '#/p/my%20app/tasks/7',
    });
  });

  it('notifies urgently when a live release check fails', () => {
    expect(
      summarizeNote('thing', {
        did: 'ended',
        who: 'forge',
        at,
        task: 9,
        end: 'broke',
        failed: null,
        pull: null,
      }),
    ).toMatchObject({
      title: 'thing: Release check failed',
      hash: '#/p/thing/tasks/9',
    });
  });

  it('notifies when a check fails on a change, and stays quiet on one that waits for the owner', () => {
    const entry = { did: 'ended', at, task: 5, end: 'waits', pull: null } as const;

    expect(summarizeNote('thing', { ...entry, who: 'beacon', failed: 'test' })).toEqual({
      title: 'thing: Check failed',
      body: 'The check test failed on the change of Beacon for task 5.',
      hash: '#/p/thing/tasks/5',
    });
    expect(summarizeNote('thing', { ...entry, who: 'forge', failed: null })).toBeNull();
  });

  it('notifies when Helm asks a question and stays quiet on routine answers', () => {
    expect(
      summarizeNote('thing', {
        did: 'answered',
        who: 'helm',
        at,
        task: 3,
        asks: true,
        changed: false,
      }),
    ).toMatchObject({
      title: 'thing: Helm has a question',
      hash: '#/p/thing/tasks/3',
    });
    expect(
      summarizeNote('thing', {
        did: 'answered',
        who: 'helm',
        at,
        task: 3,
        asks: false,
        changed: true,
      }),
    ).toBeNull();
  });

  it('notifies when Signal adds new drafts and stays quiet when zero were added', () => {
    expect(
      summarizeNote('thing', {
        did: 'sought',
        who: 'signal',
        at,
        ran: { ok: true, at, by: 'claude', added: 2, left: 0, summary: '' },
      }),
    ).toMatchObject({
      title: 'thing: 2 outreach drafts ready',
      hash: '#/p/thing/drafts',
    });
    expect(
      summarizeNote('thing', {
        did: 'sought',
        who: 'signal',
        at,
        ran: { ok: true, at, by: 'claude', added: 0, left: 0, summary: '' },
      }),
    ).toBeNull();
  });
});

describe('summarizeRewatch', () => {
  it('notifies when the live page gives no answer after a release whose watch did not end', () => {
    expect(summarizeRewatch('my app', 7)).toEqual({
      title: 'my app: Live page gives no answer',
      body: 'Task 7 was released before GritShip was closed. Its live page gives no answer now, and the release was not undone.',
      hash: '#/p/my%20app/tasks/7',
    });
  });
});

describe('untriedNotice', () => {
  it('says who does the work while agy waits for its test, and leads to the AI tools', () => {
    const notice = untriedNotice(true);

    expect(notice).toEqual({
      title: 'agy waits for its limits test',
      body: 'It gets no jobs until then, so all work runs on your Claude plan. Run the test under "AI tools".',
      hash: '#/tools',
    });
    expect(routeOf(notice.hash)).toEqual({ at: 'tools' });
  });

  it('does not say that work goes on when Claude Code is not ready', () => {
    const { body } = untriedNotice(false);

    expect(body).toContain('all work has stopped');
    expect(body).not.toContain('Claude plan');
  });
});

describe('deliverNotice', () => {
  const notice = { title: 'a', body: 'b', hash: '#/p/thing/tasks/7' };
  beforeEach(() => {
    for (const one of mac.shown.splice(0)) one.emit('close');
  });

  // What nothing holds is cleared from memory, and then macOS has nobody to give the click to.
  it('holds a notification until it was clicked or closed', () => {
    const go = vi.fn();
    deliverNotice(notice, go);
    deliverNotice(notice, go);
    expect(held()).toBe(2);

    mac.shown[0]?.emit('click');
    expect(go).toHaveBeenCalledExactlyOnceWith(notice.hash);
    expect(held()).toBe(1);
    mac.shown[1]?.emit('close');
    expect(held()).toBe(0);
  });

  it('holds no more than the newest, for macOS does not always say that one is gone', () => {
    for (let n = 0; n < HELD + 20; n += 1) deliverNotice(notice, () => {});

    expect(held()).toBe(HELD);
  });
});

describe('shows', () => {
  const page = 'file:///Applications/GritShip.app/out/renderer/index.html';

  it('is true for the screen that a notification leads to, in any of its views', () => {
    const task = `#/p/my%20app/tasks/7`;
    expect(shows(page + to('my app', { on: 'task', id: 7 }), task)).toBe(true);
    const drafts = '#/p/thing/drafts';
    for (const tab of ['waiting', 'sent'] as const) {
      expect(shows(page + to('thing', { on: 'drafts', tab, id: null }), drafts)).toBe(true);
      expect(shows(page + to('thing', { on: 'drafts', tab, id: 4 }), drafts)).toBe(true);
    }
    expect(shows(page + hashOf({ at: 'tools' }), untriedNotice(true).hash)).toBe(true);
  });

  it('is false for every other screen', () => {
    const task = '#/p/thing/tasks/7';
    for (const other of [
      to('thing', { on: 'task', id: 70 }),
      to('thing', { on: 'tasks', tab: 'open' }),
      to('thing', { on: 'overview' }),
      to('other', { on: 'task', id: 7 }),
      hashOf({ at: 'projects' }),
      '',
    ]) {
      expect(shows(page + other, task), other).toBe(false);
    }
  });
});
