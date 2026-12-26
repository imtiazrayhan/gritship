import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Answered, Connection, Conversation, Listed, Opened } from '../../shared/mail';
import { atSite, known, page, reply, talk, type Doors } from './mailbox';

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** The projects of a test: one with a repo and no site, and one that is a website. */
function projects() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-mailbox-')));
  made.push(root);
  const put = (name: string, saved: object) => {
    fs.mkdirSync(path.join(root, name));
    fs.writeFileSync(path.join(root, name, 'project.json'), JSON.stringify(saved));
  };
  put('thing', { repo: 'https://github.com/owner/thing', site: null });
  put('example.com', { repo: null, site: 'https://www.example.com/shop' });
  return root;
}

const row: Conversation = {
  id: '77',
  name: 'Kim Reader',
  address: 'kim@example.org',
  subject: 'Your shop does not take my card',
  date: '2026-12-24T09:30:00.000Z',
};
const whole: Opened = {
  ok: true,
  subject: row.subject,
  from: 'owner@example.com',
  to: row.address,
  messages: [{ own: false, name: row.name, address: row.address, date: row.date, text: 'Hi' }],
};

/** Doors that write down what they were asked, and answer with what a test gives them. */
function doors(
  listed: Listed | Error = { ok: true, conversations: [row] },
  opened = whole,
  sent: () => Promise<Answered> = () => Promise.resolve({ ok: true }),
  inboxes: Listed = { ok: false, why: 'none' },
) {
  const asked: unknown[][] = [];
  const all: Doors = {
    gmail: {
      list: (terms) => {
        asked.push(['list', terms]);
        return listed instanceof Error ? Promise.reject(listed) : Promise.resolve(listed);
      },
      read: (id, terms) => {
        asked.push(['read', id, terms]);
        return listed instanceof Error ? Promise.reject(listed) : Promise.resolve(opened);
      },
      answer: (id, to, text, terms) => {
        asked.push(['answer', id, to, text, terms]);
        return sent();
      },
    },
    resend: {
      list: (terms, whole) => {
        asked.push(['threads', terms, whole('support@example.com')]);
        return Promise.resolve(inboxes);
      },
      read: (id, terms, whole) => {
        asked.push(['thread', id, terms, whole('support@example.com')]);
        return Promise.resolve(opened);
      },
      answer: (id, to, text, terms, whole) => {
        asked.push(['respond', id, to, text, terms, whole('support@example.com')]);
        return sent();
      },
    },
  };
  return { asked, all };
}

describe('known', () => {
  it('lists the conversations that name the project or the host of its site', async () => {
    const root = projects();
    const { asked, all } = doors();

    expect(await known('example.com', all, root)).toEqual({
      gmail: { ok: true, conversations: [row] },
    });
    expect(await known('thing', all, root)).toEqual({ gmail: { ok: true, conversations: [row] } });
    // Resend is asked too, and says that it is not connected.
    expect(asked).toEqual([
      ['list', ['example.com']],
      ['threads', ['example.com'], true],
      ['list', ['thing']],
      ['threads', ['thing'], false],
    ]);
  });

  it('has the conversations of Resend beside those of Gmail, each service by itself', async () => {
    const root = projects();
    const thread = { ...row, id: 'a:b' };
    const both = doors(undefined, undefined, undefined, { ok: true, conversations: [thread] });
    expect(await known('example.com', both.all, root)).toEqual({
      gmail: { ok: true, conversations: [row] },
      resend: { ok: true, conversations: [thread] },
    });

    const one = doors({ ok: false, why: 'none' }, undefined, undefined, {
      ok: false,
      why: 'restricted',
    });
    expect(await known('example.com', one.all, root)).toEqual({
      resend: { ok: false, why: 'restricted' },
    });
  });

  it('leaves out a service that is not connected, and says why another shows nothing', async () => {
    const root = projects();
    expect(await known('thing', doors({ ok: false, why: 'none' }).all, root)).toEqual({});
    expect(await known('thing', doors({ ok: false, why: 'signin' }).all, root)).toEqual({
      gmail: { ok: false, why: 'signin' },
    });
    // What a library throws can hold anything, so no word of it goes on.
    expect(await known('thing', doors(new Error('secret words')).all, root)).toEqual({
      gmail: { ok: false, why: 'failed' },
    });
  });

  it('reads no mail for a name that is no project', async () => {
    const root = projects();
    const { asked, all } = doors();
    for (const name of ['other', '', '../thing', null, { name: 'thing' }]) {
      expect(await known(name, all, root)).toEqual({});
    }
    expect(asked).toEqual([]);
  });
});

describe('talk', () => {
  it('opens a conversation with the words that name the project', async () => {
    const root = projects();
    const { asked, all } = doors();

    expect(await talk('example.com', 'gmail', '77', all, root)).toEqual(whole);
    expect(asked).toEqual([['read', '77', ['example.com']]]);
    expect(await talk('thing', 'gmail', '77', doors(new Error('secret')).all, root)).toEqual({
      ok: false,
      why: 'failed',
    });
  });

  it('opens nothing for a name that is no project, or for a service that it does not read', async () => {
    const root = projects();
    const { asked, all } = doors();
    const gone = { ok: false, why: 'gone' };

    expect(await talk('other', 'gmail', '77', all, root)).toEqual(gone);
    expect(await talk('other', 'resend', 'a:b', all, root)).toEqual(gone);
    expect(await talk('thing', 'list', '77', all, root)).toEqual(gone);
    expect(await talk('thing', null, '77', all, root)).toEqual(gone);
    expect(asked).toEqual([]);
  });

  it('opens a conversation of Resend through its own door, with the rule for its inboxes', async () => {
    const root = projects();
    const { asked, all } = doors();

    expect(await talk('example.com', 'resend', 'a:b', all, root)).toEqual(whole);
    expect(await talk('thing', 'resend', 'a:b', all, root)).toEqual(whole);
    // The project with a repo has no site, so no inbox is one of its own.
    expect(asked).toEqual([
      ['thread', 'a:b', ['example.com'], true],
      ['thread', 'a:b', ['thing'], false],
    ]);
  });
});

describe('atSite', () => {
  const of = (site: string | null) =>
    atSite({ name: 'x', folder: '', repo: null, site } as Parameters<typeof atSite>[0]);

  it('is true for an address at the site of the project or at a host below it', () => {
    const whole = of('https://www.example.com/shop');
    for (const address of ['support@example.com', 'hello@mail.example.com', 'Hi@EXAMPLE.com']) {
      expect(whole(address), address).toBe(true);
    }
    for (const address of [
      'me@gmail.com',
      'me@notexample.com',
      'me@example.com.evil.net',
      'example.com@evil.net',
      'me@com',
      '',
    ]) {
      expect(whole(address), address).toBe(false);
    }
  });

  // A company can have several products under one host, each with a site below it.
  it('is false for an address at a host above the site, and for every address of a project without a site', () => {
    const below = of('https://shop.example.com/');
    expect(below('hello@shop.example.com')).toBe(true);
    expect(below('hello@example.com')).toBe(false);
    expect(of(null)('hello@example.com')).toBe(false);
  });
});

describe('reply', () => {
  const send = (all: Doors, root: string, more: unknown[] = ['example.com', 'gmail', '77']) =>
    reply(more[0], more[1], more[2], 'kim@example.org', 'Hello Kim.', all, root);

  it('gives the words of the owner to the door, with what a mail of the project names', async () => {
    const root = projects();
    const { asked, all } = doors();

    expect(await send(all, root)).toEqual({ ok: true });
    expect(asked).toEqual([['answer', '77', 'kim@example.org', 'Hello Kim.', ['example.com']]]);
  });

  it('sends nothing for a project that is not there, for another service, or without a conversation', async () => {
    const root = projects();
    const { asked, all } = doors();

    for (const more of [
      ['nothing', 'gmail', '77'],
      ['../thing', 'gmail', '77'],
      ['example.com', 'smtp', '77'],
      ['example.com', 'gmail', 77],
      ['example.com', 'gmail', null],
    ]) {
      expect(await send(all, root, more), JSON.stringify(more)).toEqual({ ok: false, why: 'gone' });
    }
    expect(asked).toEqual([]);
  });

  it('sends one answer at a time in a conversation, and the next one after it', async () => {
    const root = projects();
    const give: ((answered: Answered) => void)[] = [];
    const waiting = () => new Promise<Answered>((done) => give.push(done));
    const { asked, all } = doors(undefined, undefined, waiting);

    const first = send(all, root);
    // A second press while the first is on its way.
    expect(await send(all, root)).toEqual({ ok: false, why: 'busy' });
    // Another conversation does not wait for this one.
    const other = send(all, root, ['example.com', 'gmail', '78']);
    expect(asked.map(([, id]) => id)).toEqual(['77', '78']);
    give[1]?.({ ok: false, why: 'refused' });
    expect(await other).toEqual({ ok: false, why: 'refused' });
    give[0]?.({ ok: true });
    expect(await first).toEqual({ ok: true });

    const again = send(all, root);
    give[2]?.({ ok: true });
    expect(await again).toEqual({ ok: true });
    expect(asked).toHaveLength(3);
  });

  it('gives an answer in a conversation of Resend to the door of Resend, with the rule for its inboxes', async () => {
    const root = projects();
    const { asked, all } = doors();

    expect(await send(all, root, ['example.com', 'resend', 'a:b'])).toEqual({ ok: true });
    expect(await send(all, root, ['thing', 'resend', 'a:b'])).toEqual({ ok: true });
    expect(asked).toEqual([
      ['respond', 'a:b', 'kim@example.org', 'Hello Kim.', ['example.com'], true],
      ['respond', 'a:b', 'kim@example.org', 'Hello Kim.', ['thing'], false],
    ]);
  });

  // A failure without a reason can come after the email went out as well as before.
  it('cannot tell whether an answer went out when the door breaks', async () => {
    const root = projects();
    const { all } = doors(undefined, undefined, () => Promise.reject(new Error('boom')));

    expect(await send(all, root)).toEqual({ ok: false, why: 'unsure' });
    // The conversation is free again.
    expect(await send(all, root)).toEqual({ ok: false, why: 'unsure' });
  });
});

describe('page', () => {
  const gmail: Connection = {
    service: 'gmail',
    address: 'olive+shop@example.com',
    name: '',
    added: '2026-12-25T10:00:00.000Z',
  };

  it('makes the address of a conversation at Gmail, in the account of the owner', () => {
    expect(page('gmail', '1278455344230334865', [gmail])).toBe(
      'https://mail.google.com/mail/?authuser=olive%2Bshop%40example.com#all/11bdfc5cae0c8191',
    );
  });

  it('makes none of anything else that the page could give', () => {
    const resend: Connection = { ...gmail, service: 'resend' };
    expect(page('gmail', '77', [])).toBeNull();
    expect(page('gmail', '77', [resend])).toBeNull();
    expect(page('resend', '77', [gmail, resend])).toBeNull();
    for (const id of ['', '0', 'abc', '77#inbox', '77/../x', '9'.repeat(21), 77, null]) {
      expect(page('gmail', id, [gmail]), JSON.stringify(id)).toBeNull();
    }
  });
});
