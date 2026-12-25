import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Draft, Sought } from '../../shared/signal';
import { addressOf, BODY, known, PER_DAY, SUBJECT, WAITING } from './signal';

const made: string[] = [];
const temp = (name: string) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
  made.push(dir);
  return dir;
};

const profile = () => ({
  about: 'A tool that counts the visits to a website.',
  audience: 'People who run a small website.',
  stack: ['TypeScript', 'Next.js'],
  agents: {
    board: { fits: true, why: 'The repo is still worked on.' },
    coder: { fits: true, why: 'It has tests and a build.' },
    growth: { fits: true, why: 'It has public pages.' },
    outreach: { fits: true, why: 'It is public, and other sites list such tools.' },
  },
  read: '2026-12-24T10:00:00.000Z',
  by: 'claude',
  corrected: false,
});

/** A projects folder with one code project and one website. Both were read, unless the test says otherwise. */
function projects({ read = true } = {}) {
  const root = temp('gritship-signal-');
  const put = (name: string, project: object) => {
    fs.mkdirSync(path.join(root, name));
    fs.writeFileSync(path.join(root, name, 'project.json'), JSON.stringify(project));
    if (read) fs.writeFileSync(path.join(root, name, 'profile.json'), JSON.stringify(profile()));
  };
  put('thing', { repo: 'https://github.com/owner/thing', site: null });
  put('example.com', { repo: null, site: 'https://www.example.com/shop' });
  return root;
}

/** Noon of the day of the tests, by the clock of this Mac, and a moment some hours before it. */
const noon = new Date(2026, 11, 25, 12, 0, 0);
const ago = (hours: number) => new Date(noon.getTime() - hours * 3_600_000).toISOString();

/** A draft as signal.json holds it. It was added days ago, unless the test says otherwise. */
const old = (id: number, more: Partial<Draft> = {}): Draft => ({
  id,
  kind: 'link',
  site: `old${id}.example.net`,
  name: 'Sam Example',
  email: `someone@old${id}.example.net`,
  page: `https://old${id}.example.net/about`,
  why: 'Their page lists tools of this kind.',
  subject: 'A tool for your list',
  body: 'Hello Sam,\n\nI make a tool that counts visits.\n\nThank you for reading.',
  added: ago(100),
  by: 'claude',
  ...more,
});
const olds = (count: number, more: Partial<Draft> = {}) =>
  Array.from({ length: count }, (_, n) => old(n + 1, more));
const sent = { at: ago(50), as: 'sent' } as const;
const dismissed = { at: ago(50), as: 'dismissed' } as const;

const file = (root: string, name = 'thing') => path.join(root, name, 'signal.json');
const put = (root: string, record: unknown, name = 'thing') =>
  fs.writeFileSync(file(root, name), typeof record === 'string' ? record : JSON.stringify(record));

const limits = { day: PER_DAY, waiting: WAITING };
const never: Sought | null = null;

afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('addressOf', () => {
  it('takes one address in the form of one, and keeps it in lower case', () => {
    expect(addressOf('someone@example.org')).toBe('someone@example.org');
    expect(addressOf('  Some.One+news@Mail.Example.ORG\n')).toBe('some.one+news@mail.example.org');
    expect(addressOf('a_b-c@xn--bcher-kva.example')).toBe('a_b-c@xn--bcher-kva.example');
    expect(addressOf('x@example.org')).toBe('x@example.org');
  });

  it('takes nothing that is not one plain address', () => {
    const none = [
      '',
      'someone',
      '@example.org',
      'someone@',
      'someone@example',
      'someone@localhost',
      'someone@127.0.0.1',
      'someone@[127.0.0.1]',
      'someone@example..org',
      'someone@-example.org',
      'someone@example.org.',
      'some one@example.org',
      'some..one@example.org',
      '.someone@example.org',
      'someone.@example.org',
      'someone@example.org, other@example.org',
      'someone@example.org;other@example.org',
      'someone@example.org other@example.org',
      'someone@other@example.org',
      'Sam Example <someone@example.org>',
      '"someone"@example.org',
      'mailto:someone@example.org',
      // What would add a receiver, a header or other words to a mailto link.
      'someone@example.org?cc=other@example.org',
      'someone@example.org&bcc=other@example.org',
      'someone%40example.org',
      'someone@example.org%0Abcc:other@example.org',
      'someone@example.org\nbcc: other@example.org',
      // A Cyrillic letter that looks like a Latin one, and a space that cannot be seen.
      's\u043emeone@example.org',
      'someone@ex\u0430mple.org',
      'someone\u200b@example.org',
      `${'a'.repeat(65)}@example.org`,
      `someone@${'a'.repeat(64)}.org`,
      `someone@${'a.'.repeat(125)}org`,
      null,
      undefined,
      5,
      ['someone@example.org'],
      { email: 'someone@example.org' },
    ];

    for (const value of none) expect(addressOf(value), JSON.stringify(value)).toBeNull();
  });
});

describe('known', () => {
  it('knows an empty record for a project where Signal never ran, or that is not there', () => {
    const root = projects();
    const empty = {
      drafts: [],
      last: never,
      running: false,
      room: PER_DAY,
      readable: true,
      limits,
    };

    expect(known('thing', root, noon)).toEqual(empty);
    expect(known('none', root, noon)).toEqual(empty);
    expect(known('../thing', root, noon)).toEqual(empty);
  });

  it('reads the drafts that wait, and the ones that were sent or dismissed', () => {
    const root = projects();
    const drafts = [
      old(1),
      old(2, { closed: sent }),
      old(3, { kind: 'partner', closed: dismissed }),
    ];
    const last: Sought = {
      ok: true,
      at: ago(100),
      by: 'claude',
      added: 3,
      left: 1,
      summary: 'Three sites.',
    };
    put(root, { drafts, last });

    expect(known('thing', root, noon)).toEqual({
      drafts,
      last,
      running: false,
      room: PER_DAY,
      readable: true,
      limits,
    });
  });

  it('reads no record from a folder that is no project', () => {
    const root = projects();
    fs.mkdirSync(path.join(root, 'stray'));
    put(root, { drafts: [old(1)], last: null }, 'stray');

    expect(known('stray', root, noon).drafts).toEqual([]);
  });

  it('reads a record that was changed by hand like the answer of a model', () => {
    const root = projects();
    const loud = {
      ...old(1),
      email: '  Someone@Old1.Example.NET ',
      site: ' WWW.Old1.Example.NET',
      name: `  Sam\u0007\nExample ${'x'.repeat(200)}`,
      why: `First line.\r\n\r\n\r\n\r\nSecond\tline.\u0000 ${'y'.repeat(900)}`,
      subject: `A\nsubject ${'s'.repeat(300)}`,
      body: `Hello,\r\n\r\n\r\n\r\nA bell\u0007 rings. ${'z'.repeat(3000)}`,
      extra: 'not kept',
    };
    put(root, { drafts: [loud], last: null, more: 1 });

    const draft = known('thing', root, noon).drafts[0];

    expect(draft?.email).toBe('someone@old1.example.net');
    expect(draft?.site).toBe('old1.example.net');
    expect(draft?.name).toHaveLength(80);
    expect(draft?.name.startsWith('Sam Example xxx')).toBe(true);
    expect(draft?.why).toHaveLength(400);
    expect(draft?.why.startsWith('First line.\n\nSecond line. yyy')).toBe(true);
    expect(draft?.subject).toHaveLength(SUBJECT);
    expect(draft?.subject.startsWith('A subject sss')).toBe(true);
    expect(draft?.body).toHaveLength(BODY);
    expect(draft?.body.startsWith('Hello,\n\nA bell rings. zzz')).toBe(true);
    expect(draft).not.toHaveProperty('extra');
  });

  it('trusts no record in which one draft does not show, so that nobody on it is forgotten', () => {
    const root = projects();
    const bad = [
      'not json',
      '[]',
      'null',
      JSON.stringify({ last: null }),
      JSON.stringify({ drafts: 'none' }),
      JSON.stringify({ drafts: [old(1), 'a draft'] }),
      JSON.stringify({ drafts: [{ ...old(1), id: 0 }] }),
      JSON.stringify({ drafts: [{ ...old(1), id: 1.5 }] }),
      JSON.stringify({ drafts: [{ ...old(1), id: '1' }] }),
      JSON.stringify({ drafts: [old(1), old(1)] }),
      JSON.stringify({ drafts: [{ ...old(1), kind: 'customer' }] }),
      JSON.stringify({ drafts: [{ ...old(1), email: 'someone' }] }),
      JSON.stringify({ drafts: [{ ...old(1), email: 'a@example.net, b@example.net' }] }),
      JSON.stringify({ drafts: [{ ...old(1), email: null }] }),
      JSON.stringify({ drafts: [{ ...old(1), site: 'https://old1.example.net' }] }),
      JSON.stringify({ drafts: [{ ...old(1), site: 'localhost' }] }),
      JSON.stringify({ drafts: [{ ...old(1), site: '' }] }),
      JSON.stringify({ drafts: [{ ...old(1), page: 'javascript:alert(1)' }] }),
      JSON.stringify({ drafts: [{ ...old(1), page: 'file:///etc/hosts' }] }),
      JSON.stringify({ drafts: [{ ...old(1), page: 'old1.example.net/about' }] }),
      JSON.stringify({ drafts: [{ ...old(1), page: 'https://someone:secret@example.net/' }] }),
      JSON.stringify({ drafts: [{ ...old(1), subject: ' \n ' }] }),
      JSON.stringify({ drafts: [{ ...old(1), body: ' \u0007 ' }] }),
      JSON.stringify({ drafts: [{ ...old(1), added: 'yesterday' }] }),
      JSON.stringify({ drafts: [{ ...old(1), by: 'someone' }] }),
      JSON.stringify({ drafts: [{ ...old(1), closed: null }] }),
      JSON.stringify({ drafts: [{ ...old(1), closed: { as: 'sent' } }] }),
      JSON.stringify({ drafts: [{ ...old(1), closed: { at: 'yesterday', as: 'sent' } }] }),
      JSON.stringify({ drafts: [{ ...old(1), closed: { at: sent.at, as: 'opened' } }] }),
    ];
    const without = (field: keyof Draft) => {
      const draft: Partial<Draft> = old(1);
      delete draft[field];
      return JSON.stringify({ drafts: [draft] });
    };
    bad.push(without('email'), without('site'), without('page'), without('added'), without('id'));

    for (const text of bad) {
      put(root, text);

      expect(known('thing', root, noon), text).toEqual({
        drafts: [],
        last: never,
        running: false,
        room: 0,
        readable: false,
        limits,
      });
      expect(fs.readFileSync(file(root), 'utf8'), text).toBe(text);
    }
  });

  it('trusts no record that it cannot open, which is another thing than no record', () => {
    const root = projects();
    // A folder in the place of the file: reading it fails, and not because nothing is there.
    fs.mkdirSync(file(root));

    expect(known('thing', root, noon)).toMatchObject({ readable: false, room: 0 });
  });

  it('shows the way a run ended only when it is one that a run can end', () => {
    const root = projects();
    const shown = (last: unknown) => {
      put(root, { drafts: [old(1)], last });
      const signal = known('thing', root, noon);
      // How a run ended is worth less than the people on the record: they stay.
      expect(signal.drafts, JSON.stringify(last)).toEqual([old(1)]);
      return signal.last;
    };
    const good = { ok: true, at: ago(1), by: 'claude', added: 2, left: 0, summary: 'Two.' };

    expect(shown(good)).toEqual(good);
    expect(shown({ ...good, summary: `Two\nlines. ${'z'.repeat(900)}` })).toMatchObject({
      summary: expect.stringMatching(/^Two lines\. z{289}$/),
    });
    expect(shown({ ok: false, at: ago(1), why: 'later', detail: 'x\ny' })).toEqual({
      ok: false,
      at: ago(1),
      why: 'later',
      detail: 'x y',
    });
    expect(shown({ ok: false, at: ago(1), why: 'failed', detail: null })).toEqual({
      ok: false,
      at: ago(1),
      why: 'failed',
      detail: null,
    });
    for (const last of [
      null,
      'done',
      { ...good, at: 'yesterday' },
      { ...good, by: 'someone' },
      { ...good, added: -1 },
      { ...good, added: 1.5 },
      { ...good, left: '2' },
      { ok: 'yes', at: ago(1) },
      // What stands in the way before a run begins is never kept, so it is not read either.
      { ok: false, at: ago(1), why: 'day', detail: '5' },
      { ok: false, at: ago(1), why: 'unknown', detail: null },
    ]) {
      expect(shown(last), JSON.stringify(last)).toBeNull();
    }
  });

  it('says how many drafts a run may add now', () => {
    const root = projects();
    const today = (id: number, more: Partial<Draft> = {}) => old(id, { added: ago(2), ...more });

    put(root, { drafts: [today(1), today(2)], last: null });
    expect(known('thing', root, noon).room).toBe(PER_DAY - 2);

    // The day is used up by what was proposed, whatever the owner did with it since.
    put(root, {
      drafts: [today(1, { closed: sent }), today(2, { closed: dismissed }), today(3)],
      last: null,
    });
    expect(known('thing', root, noon).room).toBe(PER_DAY - 3);

    put(root, { drafts: Array.from({ length: PER_DAY }, (_, n) => today(n + 1)), last: null });
    expect(known('thing', root, noon).room).toBe(0);

    // Drafts of other days that still wait leave room only up to the number that may wait.
    put(root, { drafts: olds(WAITING - 1), last: null });
    expect(known('thing', root, noon).room).toBe(1);
    put(root, { drafts: olds(WAITING), last: null });
    expect(known('thing', root, noon).room).toBe(0);
    put(root, { drafts: olds(WAITING, { closed: sent }), last: null });
    expect(known('thing', root, noon).room).toBe(PER_DAY);
  });

  it('counts a day by the calendar of this Mac', () => {
    const root = projects();
    const at = (hour: number, minute: number) => new Date(2026, 11, 25, hour, minute).toISOString();
    const lastNight = new Date(2026, 11, 24, 23, 59).toISOString();
    const drafts = [
      old(1, { added: lastNight, closed: sent }),
      old(2, { added: at(0, 1), closed: sent }),
      old(3, { added: at(9, 0), closed: sent }),
    ];
    put(root, { drafts, last: null });

    expect(known('thing', root, new Date(2026, 11, 25, 23, 59)).room).toBe(PER_DAY - 2);
    expect(known('thing', root, new Date(2026, 11, 26, 0, 1)).room).toBe(PER_DAY);
    // A clock that was set back gives no second helping: a draft of a later day counts for today.
    expect(known('thing', root, new Date(2026, 11, 24, 12, 0)).room).toBe(PER_DAY - 3);
  });
});
