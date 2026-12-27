import { describe, expect, it } from 'vitest';
import { routeOf } from '../renderer/src/route';
import { summarizeNote, summarizeRewatch, untriedNotice } from './notify';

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
