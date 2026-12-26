import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Connection, Conversation, Listed, Opened } from '../../shared/mail';
import { known, page, talk, type Doors } from './mailbox';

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
function doors(listed: Listed | Error = { ok: true, conversations: [row] }, opened = whole) {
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
    expect(asked).toEqual([
      ['list', ['example.com']],
      ['list', ['thing']],
    ]);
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
    expect(await talk('thing', 'resend', '77', all, root)).toEqual(gone);
    expect(await talk('thing', 'list', '77', all, root)).toEqual(gone);
    expect(await talk('thing', null, '77', all, root)).toEqual(gone);
    expect(asked).toEqual([]);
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
