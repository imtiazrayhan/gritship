import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Conversation, Mailbox } from '../../shared/mail';
import { due, performanceOf, phase, pitchFor } from '../../shared/outreach';
import type { Draft } from '../../shared/signal';
import { change, observe } from './outreach';
import { known, letter, send } from './signal';
import type { Get } from './seo';

let root: string;
const sent = '2026-12-01T10:00:00.000Z';
const now = () => new Date('2026-12-08T10:00:00.000Z');
const pitch: Draft = {
  id: 1,
  kind: 'partner',
  site: 'publisher.example.org',
  email: 'editor@publisher.example.org',
  page: 'https://publisher.example.org/about',
  name: 'Jamie',
  subject: 'A short workshop together',
  body: 'A workshop proposal.',
  why: 'The audience overlaps.',
  by: 'claude',
  added: sent,
  closed: { as: 'sent', through: 'gmail', at: sent },
};
const resource = 'https://example.org/guide';
const link: Draft = {
  ...pitch,
  kind: 'link',
  resource,
  body: 'Can you include this?\n' + resource,
  backlink: {
    article: 'https://publisher.example.org/article',
    before: { at: sent, result: 'absent' },
  },
};
const save = (drafts: Draft[], project = 'one') =>
  fs.writeFileSync(path.join(root, project, 'signal.json'), JSON.stringify({ drafts, last: null }));
const box = (more: Partial<Conversation> = {}): Mailbox => ({
  gmail: {
    ok: true,
    conversations: [
      {
        id: '123',
        name: 'Reader',
        address: 'reader@example.net',
        date: sent,
        subject: 'Private subject',
        pitch: 1,
        own: true,
        canFollowUp: true,
        ...more,
      },
    ],
  },
});
const follow = { do: 'follow', id: 1 };
const get: Get = async () => {
  throw new Error('No network access');
};
const act = (action: unknown, check = async () => box(), read = get) =>
  change('one', action, check, root, read, now);
const state = () => known('one', root);
const status = () => phase(state(), pitch, now().getTime());

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-outreach-'));
  for (const name of ['one', 'two']) {
    fs.mkdirSync(path.join(root, name));
    fs.writeFileSync(
      path.join(root, name, 'project.json'),
      JSON.stringify({ repo: 'https://github.com/org/' + name }),
    );
  }
  save([pitch]);
});
afterEach(() => fs.rmSync(root, { force: true, recursive: true }));

describe('sent pitches', () => {
  it('keeps a manually linked reply beside a sent-only thread through refresh and prevents another follow-up', async () => {
    observe('one', box(), root);
    const thread = { service: 'gmail', id: '456' } as const;
    const check = async () => box({ id: thread.id, pitch: undefined, own: false });
    expect((await act({ do: 'link', id: 1, thread }, check)).ok).toBe(true);
    observe('one', box(), root);
    expect(status()).toBe('Replied');
    expect(pitchFor(state(), 'gmail', '456')).toEqual(pitch);
    expect(pitchFor(state(), 'gmail', '123')).toEqual(pitch);
    expect((await act(follow)).ok).toBe(false);
    expect((await act({ do: 'unlink', id: 1 })).ok).toBe(true);
    expect(pitchFor(state(), 'gmail', '456')).toBeUndefined();
    expect(pitchFor(state(), 'gmail', '123')).toEqual(pitch);
  });
  it('links replies without retaining private mail and never loses a stop on an incomplete read', async () => {
    observe('one', box({ own: false, replied: true, canFollowUp: false }), root);
    expect(pitchFor(state(), 'gmail', '123')).toEqual(pitch);
    expect(pitchFor(state(), 'resend', '123')).toBeUndefined();
    expect(status()).toBe('Replied');
    const stored = fs.readFileSync(path.join(root, 'one', 'outreach.json'), 'utf8');
    expect(stored).not.toMatch(/Private subject|Reader|@/);
    observe('one', box(), root);
    expect(status()).toBe('Replied');
    expect(await act(follow)).toMatchObject({ ok: false });
    expect((await act({ do: 'outcome', id: 1, outcome: 'interested' })).ok).toBe(true);
    expect(status()).toBe('Interested');
    expect(performanceOf([pitch], state().outreach)).toMatchObject({
      sent: 1,
      replies: 1,
      positive: 1,
    });
    await act({ do: 'outcome', id: 1, outcome: 'successful' });
    expect(status()).toBe('Successful');
    expect(performanceOf([pitch], state().outreach)).toMatchObject({
      sent: 1,
      replies: 1,
      positive: 1,
      partnerships: 1,
    });
    await act({ do: 'outcome', id: 1, outcome: null });
    expect(status()).toBe('Replied');
    save([{ ...pitch, email: 'replacement@publisher.example.org' }]);
    expect(pitchFor(state(), 'gmail', '123')).toBeUndefined();
  });

  it('uses only a sent pitch from that service and accepts an explicit link to a visible unmatched reply', async () => {
    observe('one', { resend: box().gmail }, root);
    expect(pitchFor(state(), 'resend', '123')).toBeUndefined();
    const action = { do: 'link', id: 1, thread: { service: 'gmail', id: '123' } };
    expect((await act(action)).ok).toBe(false);
    expect(
      (await act(action, async () => box({ id: '456', pitch: undefined, own: false }))).ok,
    ).toBe(false);
    const manual = async () => box({ pitch: undefined, own: false });
    expect((await act(action, manual)).ok).toBe(true);
    expect(status()).toBe('Replied');
    expect((await act(follow)).ok).toBe(false);
    expect((await act({ do: 'unlink', id: 1 })).ok).toBe(true);
    expect(pitchFor(state(), 'gmail', '123')).toBeUndefined();
    expect(status()).toBe('Follow-up due');
  });

  it('validates external input, never links untrusted paths or overwrites corrupt files', async () => {
    for (const action of [
      null,
      {},
      { do: 'wait', days: 0 },
      { do: 'wait', days: 31 },
      { do: 'wait', days: 2.2 },
      { do: 'outcome', id: 0, outcome: 'replied' },
      { do: 'outcome', id: 1, outcome: 'sent' },
      { do: 'link', id: 1, thread: { service: 'gmail', id: '../../other' } },
      { do: 'block', email: 'x@example.org,joe@example.org' },
    ]) {
      expect((await act(action)).ok).toBe(false);
    }
    expect((await change('../one', follow, async () => box(), root)).ok).toBe(false);
    const file = path.join(root, 'one', 'outreach.json');
    fs.writeFileSync(file, '{');
    observe('one', box(), root);
    expect((await act(follow)).ok).toBe(false);
    expect(fs.readFileSync(file, 'utf8')).toBe('{');
    expect(state().outreach?.unreadable).toBe(true);
  });
});

describe('follow-ups', () => {
  it('uses an adjustable wait and prepares one repeatable draft, checking the original on each review', async () => {
    const check = vi.fn(async () => box());
    expect((await act({ do: 'wait', days: 8 })).ok).toBe(true);
    expect(status()).toBe('Sent');
    expect((await act(follow, check)).ok).toBe(false);
    expect(check).not.toHaveBeenCalled();
    await act({ do: 'wait', days: 7 });
    expect(status()).toBe('Follow-up due');
    const first = await act(follow, check);
    expect(first).toMatchObject({ ok: true, text: expect.stringContaining('Hi Jamie') });
    expect(first).toMatchObject({ text: expect.stringContaining(pitch.subject) });
    expect(status()).toBe('Follow-up drafted');
    expect(await act(follow, check)).toEqual(first);
    expect(check).toHaveBeenCalledTimes(2);
    expect(check).toHaveBeenCalledWith(pitch);
    expect(state().drafts).toEqual([pitch]);
    expect((await act({ do: 'followed', id: 1 })).ok).toBe(true);
    expect(status()).toBe('Followed up');
    expect((await act(follow, check)).ok).toBe(false);
    expect(check).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['Reply', { replied: true }, 'Replied'],
    ['Bounce', { bounced: true }, 'Bounced'],
    ['Opt-out', { optedOut: true }, 'Opted out'],
    ['Manual follow-up', { followedUp: true }, 'Followed up'],
  ] as const)('stops when the latest check finds a %s', async (_, event, expected) => {
    expect((await act(follow, async () => box(event))).ok).toBe(false);
    expect(status()).toBe(expected);
    expect((await act(follow)).ok).toBe(false);
    expect(known('two', root).outreach?.blocked).toBeUndefined();
  });

  it('never infers safety from an absent, ambiguous or incomplete thread, or unconfirmed delivery', async () => {
    for (const list of [
      {},
      { gmail: { ok: false, why: 'offline' } },
      box({ own: false }),
      box({ canFollowUp: undefined }),
      box({ pitch: 7 }),
      box({ id: 'bad/id' }),
    ] as Mailbox[]) {
      expect((await act(follow, async () => list)).ok).toBe(false);
    }
    expect(
      await act(follow, async () => {
        throw new Error('private');
      }),
    ).toEqual({ ok: false, why: expect.not.stringContaining('private') });
    for (const draft of [
      { ...pitch, closed: undefined },
      { ...pitch, closed: { as: 'sent' as const, at: sent } },
      { ...pitch, tried: { through: 'gmail' as const, at: sent } },
    ]) {
      save([draft]);
      expect(due(state(), draft, now().getTime())).toBe(false);
      expect((await act(follow)).ok).toBe(false);
    }
  });

  it('requires a fresh clear backlink check and records a newly confirmed link without inventing a reply', async () => {
    save([link]);
    const page =
      (body: string): Get =>
      async () => ({ status: 200, whole: true, headers: { 'content-type': 'text/html' }, body });
    expect((await act(follow)).ok).toBe(false);
    expect((await act(follow, undefined, page('<p>Article</p>'))).ok).toBe(true);
    expect((await act(follow, undefined, page('<a href="' + resource + '">Guide</a>'))).ok).toBe(
      false,
    );
    expect(phase(state(), link)).toBe('Successful');
    expect(performanceOf([link], state().outreach)).toMatchObject({ backlinks: 1, replies: 0 });
    expect((await act(follow, undefined, page('<p>Article</p>'))).ok).toBe(false);
  });

  it('checks eligibility again if the owner blocks a contact during the mailbox check', async () => {
    const did = await act(follow, async () => {
      await act({ do: 'block', email: pitch.email });
      return box();
    });
    expect(did.ok).toBe(false);
    expect(status()).toBe('On hold');
  });
});

describe('shared exclusions', () => {
  it('guards manual drafts, scheduled sends and mailto links in another project', async () => {
    save([{ ...pitch, closed: undefined }], 'two');
    const post = vi.fn(async () => null);
    expect((await act({ do: 'block', email: pitch.email.toUpperCase() })).ok).toBe(true);
    expect(known('two', root).outreach?.blocked).toEqual([pitch.email]);
    expect(await send('two', 1, 'gmail', post, root)).toMatchObject({ ok: false, why: 'blocked' });
    expect(letter('two', 1, root)).toBeNull();
    expect(post).not.toHaveBeenCalled();
    expect((await act({ do: 'allow', email: pitch.email })).ok).toBe(true);
    expect(letter('two', 1, root)).toContain('mailto:');
    expect((await send('two', 1, 'gmail', post, root)).ok).toBe(true);
    expect(post).toHaveBeenCalledOnce();
  });

  it('fails closed on a damaged do-not-contact list', async () => {
    const file = path.join(root, '.do-not-contact.json');
    fs.writeFileSync(file, '["invalid"]');
    save([{ ...pitch, closed: undefined }]);
    const post = vi.fn(async () => null);
    expect((await act({ do: 'allow', email: pitch.email })).ok).toBe(false);
    expect(fs.readFileSync(file, 'utf8')).toBe('["invalid"]');
    expect(letter('one', 1, root)).toBeNull();
    expect((await send('one', 1, 'resend', post, root)).ok).toBe(false);
    expect(post).not.toHaveBeenCalled();
  });
});
