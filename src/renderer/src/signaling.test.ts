import { describe, expect, it } from 'vitest';
import type { AiState } from '../../shared/ai';
import type { Draft, Signal, Sought, Unmarked, Unsent, Unsought } from '../../shared/signal';
import {
  ABOUT,
  ABOUT_CONNECTED,
  aloud,
  aside,
  asks,
  barred,
  CAUTION,
  ending,
  FINAL,
  fresh,
  halt,
  keep,
  label,
  none,
  numbers,
  offer,
  outcome,
  pledge,
  reason,
  refusal,
  split,
  tally,
  titled,
  told,
  sender,
  sends,
  standing,
  unopened,
  unsent,
  verdict,
  whom,
  type Now,
} from './signaling';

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

const draft = (id: number, more: Partial<Draft> = {}): Draft => ({
  id,
  kind: 'link',
  site: `site${id}.example.org`,
  name: 'Sam Example',
  email: `someone@site${id}.example.org`,
  page: `https://site${id}.example.org/contact`,
  why: 'Their page lists tools of this kind.',
  subject: 'A tool for your list',
  body: 'Hello Sam,\n\nI make a tool.',
  added: '2026-12-20T08:00:00.000Z',
  by: 'claude',
  ...more,
});
const drafts = (count: number, more: Partial<Draft> = {}) =>
  Array.from({ length: count }, (_, n) => draft(n + 1, more));

const at = '2026-12-25T10:02:00.000Z';
const sent = { at: '2026-12-24T21:05:00.000Z', as: 'sent' } as const;
const dismissed = { at: '2026-12-24T21:05:00.000Z', as: 'dismissed' } as const;
const good: Sought = {
  ok: true,
  at,
  by: 'claude',
  added: 2,
  left: 0,
  summary: 'Two sites list such tools.',
};
const bad: Sought = { ok: false, at, why: 'later', detail: 'out of quota' };

const limits = { day: 5, waiting: 10 };
const signal = (more: Partial<Signal> = {}): Signal => ({
  drafts: [],
  last: null,
  running: false,
  room: 5,
  readable: true,
  limits,
  ...more,
});

/** The screen at rest: Claude Code is ready, there is room, and nothing else goes on. */
const now = (more: Partial<Now> = {}): Now => ({
  signal: signal(),
  ai: ai(true, false),
  atWork: false,
  radar: false,
  beacon: false,
  own: null,
  reading: false,
  fault: null,
  ...more,
});

const NO_AI = 'No AI tool is ready. Open the AI tools in Settings and connect one.';
const NO_WEB =
  'Only Claude Code can search the web, and Claude Code is not ready. Open the AI tools in Settings and connect it.';
const BROKEN =
  'The file signal.json in the folder of this project cannot be read. It says whom Signal proposed before, and without it Signal could propose the same people again. So Signal adds nothing until you correct the file.';
const FULL =
  '10 drafts wait for you, and no more may wait. Send or dismiss some, and Signal can add more.';
const DAY =
  'Signal added 5 drafts today, and that is the limit for a day. It can add more tomorrow.';
const FOR_RADAR = 'Signal waits while Radar is at work: one run at a time spares your AI plan.';
const FOR_BEACON = 'Signal waits while Beacon is at work: one run at a time spares your AI plan.';
const FOR_READING = 'Signal waits while GritShip reads the project.';
const AT_WORK =
  'Signal is at work. This can take a few minutes. You can leave this screen, and the run goes on.';
const NEVER = 'Signal has not run for this project yet.';

describe('ABOUT', () => {
  it('says what Signal is, and that the user sends', () => {
    expect(ABOUT).toBe(
      'Signal finds people who are worth one email about the product, and writes a draft for each. GritShip sends no email. You send a draft from your own mail program, and then you say so here.',
    );
  });
});

describe('offer', () => {
  it('says what the button of Signal does, and that Signal is at work', () => {
    expect(offer(false)).toBe('Run Signal now');
    expect(offer(true)).toBe('Signal is at work…');
  });
});

describe('barred', () => {
  it('says why no run of Signal can begin with the AI tools as they are', () => {
    expect(barred(ai(true, true))).toBeNull();
    expect(barred(ai(true, false))).toBeNull();
    // agy cannot search the web by itself.
    expect(barred(ai(false, true))).toContain('Only Claude Code can search the web');
    expect(barred(ai(false, false))).toContain('No AI tool is ready.');
  });
});

describe('halt', () => {
  it('holds nothing back when Claude Code is ready, there is room and nothing else goes on', () => {
    expect(halt(now())).toBeNull();
    // Closed drafts take no place among the ones that wait.
    const full = signal({ drafts: [...drafts(9), draft(10, { closed: sent })], room: 1 });
    expect(halt(now({ signal: full, ai: ai(true, true) }))).toBeNull();
  });

  it('says that no AI tool is ready', () => {
    expect(halt(now({ ai: ai(false, false) }))).toBe(NO_AI);
  });

  it('says that Signal needs Claude Code, also for a project with a repo', () => {
    expect(halt(now({ ai: ai(false, true) }))).toBe(NO_WEB);
  });

  it('says that the record cannot be read, and never to move it away', () => {
    const broken = now({ signal: signal({ readable: false, room: 0 }) });

    expect(halt(broken)).toBe(BROKEN);
    // Without the file Signal would forget everyone whom it proposed.
    expect(halt(broken)).not.toMatch(/move|delete|remove/);
  });

  it('says that too many drafts wait, and what makes room', () => {
    const full = signal({ drafts: [...drafts(10), draft(11, { closed: sent })], room: 0 });

    expect(halt(now({ signal: full }))).toBe(FULL);
  });

  it('says that the limit of the day is reached', () => {
    const today = signal({ drafts: drafts(5, { closed: sent }), room: 0 });

    expect(halt(now({ signal: today }))).toBe(DAY);
  });

  it('has Signal wait while Radar or Beacon is at work', () => {
    expect(halt(now({ radar: true }))).toBe(FOR_RADAR);
    expect(halt(now({ beacon: true }))).toBe(FOR_BEACON);
    expect(halt(now({ radar: true, beacon: true }))).toBe(FOR_RADAR);
  });

  it('has Signal wait while an agent of the user is at work', () => {
    expect(halt(now({ own: 'Price watch' }))).toBe(
      'Signal waits while "Price watch" is at work: one run at a time spares your AI plan.',
    );
  });

  it('has Signal wait while GritShip reads the project', () => {
    expect(halt(now({ reading: true }))).toBe(FOR_READING);
  });

  it('names first what does not pass by itself', () => {
    const busy = { radar: true, beacon: true, reading: true };
    const broken = signal({ readable: false, room: 0 });
    const full = signal({ drafts: drafts(10), room: 0 });
    const today = signal({ room: 0 });

    expect(halt(now({ ...busy, ai: ai(false, false), signal: broken }))).toBe(NO_AI);
    expect(halt(now({ ...busy, ai: ai(false, true), signal: broken }))).toBe(NO_WEB);
    expect(halt(now({ ...busy, signal: broken }))).toBe(BROKEN);
    // Room is 0 here for both limits. The user can do something about this one.
    expect(halt(now({ ...busy, signal: full }))).toBe(FULL);
    expect(halt(now({ ...busy, signal: today }))).toBe(DAY);
    expect(halt(now(busy))).toBe(FOR_RADAR);
    expect(halt(now({ beacon: true, reading: true }))).toBe(FOR_BEACON);
  });
});

describe('pledge', () => {
  it('says what a run does, what it adds at most, and that it sends nothing', () => {
    expect(pledge(5, limits)).toBe(
      'Signal has Claude Code search the web and read pages, and adds at most 5 drafts to the list. A run sends nothing, and nobody is proposed twice. Signal adds at most 5 drafts in a day, and none while 10 wait for you. A run works on your Claude plan and can take a few minutes.',
    );
    expect(pledge(1, { day: 4, waiting: 8 })).toBe(
      'Signal has Claude Code search the web and read pages, and adds at most one draft to the list. A run sends nothing, and nobody is proposed twice. Signal adds at most 4 drafts in a day, and none while 8 wait for you. A run works on your Claude plan and can take a few minutes.',
    );
  });
});

describe('reason', () => {
  it('says for every way to fail why a run of Signal added nothing', () => {
    const all: Record<Unsought, [string | null, string]> = {
      unknown: [
        null,
        'This project is not in the folder of GritShip any more. Go back to the projects.',
      ],
      ai: [null, NO_AI],
      web: [null, NO_WEB],
      unread: [
        null,
        'GritShip has not read this project yet. Have it read first: Signal works from what GritShip understood.',
      ],
      unreadable: [null, BROKEN],
      day: ['5', DAY],
      full: ['10', FULL],
      later: ['out of quota', 'No AI could do the run now: "out of quota". Try again later.'],
      failed: ['boom', 'That did not work: "boom". Try again.'],
    };

    for (const [why, [detail, words]] of Object.entries(all)) {
      expect(reason(why as Unsought, detail), why).toBe(words);
    }
  });

  it('has words for a reason that came without its detail', () => {
    expect(reason('day', null)).toBe(
      'Signal reached its limit for a day. It can add more tomorrow.',
    );
    expect(reason('full', null)).toBe(
      'Too many drafts wait for you. Send or dismiss some, and Signal can add more.',
    );
    expect(reason('later', null)).toBe('No AI could do the run now. Try again later.');
    expect(reason('failed', null)).toBe('That did not work. Try again.');
  });
});

describe('outcome', () => {
  it('says which tool did the run of Signal, when, and what it added', () => {
    expect(outcome(good, 'UTC')).toBe(
      'Claude Code did the last run of Signal, on 25 December 2026 at 10:02, and added 2 drafts. It said: "Two sites list such tools."',
    );
    expect(outcome({ ...good, added: 1, summary: '' }, 'UTC')).toBe(
      'Claude Code did the last run of Signal, on 25 December 2026 at 10:02, and added one draft.',
    );
    expect(outcome({ ...good, by: 'agy', added: 0, summary: '' }, 'UTC')).toBe(
      'Gemini, through agy, did the last run of Signal, on 25 December 2026 at 10:02, and added no draft.',
    );
  });

  it('says how many people the AI named and GritShip did not take', () => {
    expect(outcome({ ...good, left: 3 }, 'UTC')).toBe(
      'Claude Code did the last run of Signal, on 25 December 2026 at 10:02, and added 2 drafts. It said: "Two sites list such tools." GritShip left out 3 people whom the AI named: they were proposed before, did not pass a check, or were more than the limit allows.',
    );
    expect(outcome({ ...good, added: 0, left: 1, summary: '' }, 'UTC')).toBe(
      'Claude Code did the last run of Signal, on 25 December 2026 at 10:02, and added no draft. GritShip left out one person whom the AI named: they were proposed before, did not pass a check, or were more than the limit allows.',
    );
  });

  it('shows the moment in the time zone of the Mac', () => {
    expect(outcome(good, 'Asia/Dhaka')).toContain('on 25 December 2026 at 16:02,');
    expect(outcome(good, 'America/Los_Angeles')).toContain('on 25 December 2026 at 02:02,');
  });

  it('says why a run of Signal added nothing', () => {
    expect(outcome(bad, 'UTC')).toBe(
      'The run of Signal of 25 December 2026 at 10:02 added no draft. No AI could do the run now: "out of quota". Try again later.',
    );
    expect(outcome({ ok: false, at, why: 'full', detail: '10' }, 'UTC')).toBe(
      `The run of Signal of 25 December 2026 at 10:02 added no draft. ${FULL}`,
    );
  });
});

describe('refusal', () => {
  it('says for every reason why a draft was not marked', () => {
    const all: Record<Unmarked, [string | null, string]> = {
      unknown: [
        null,
        'This project is not in the folder of GritShip any more. Go back to the projects.',
      ],
      unreadable: [
        null,
        'The file signal.json in the folder of this project cannot be read, so nothing was changed. Correct the file, then try again.',
      ],
      gone: [null, 'This draft is not in the file signal.json any more.'],
      closed: ['sent', 'This draft was marked as sent before, and it stays so.'],
      busy: [null, 'GritShip sends this draft now. Wait until that ended.'],
      failed: ['boom', 'That did not work: "boom". Try again.'],
    };

    for (const [why, [detail, words]] of Object.entries(all)) {
      expect(refusal(why as Unmarked, detail), why).toBe(words);
    }
    expect(refusal('closed', 'dismissed')).toBe(
      'This draft was dismissed before, and it stays so.',
    );
    expect(refusal('closed', null)).toBe(
      'This draft was sent or dismissed before, and it stays so.',
    );
  });
});

describe('unopened', () => {
  it('says why no mail and no page opened', () => {
    expect(unopened('mail')).toBe(
      'There is no draft to open. It does not wait for you any more, GritShip sends it now, or the file signal.json cannot be read.',
    );
    expect(unopened('page')).toBe(
      'There is no page to open. The draft is not in the file signal.json any more, or the file cannot be read.',
    );
  });
});

describe('ABOUT_CONNECTED', () => {
  it('says that nothing goes out without the presses of the user', () => {
    expect(ABOUT_CONNECTED).toBe(
      'Signal finds people who are worth one email about the product, and writes a draft for each. GritShip sends a draft through your mail connection only after you press two buttons for it. You can also send it from your own mail program, and then you say so here.',
    );
  });
});

describe('sender', () => {
  it('names the connection, and the address with the name that the reader sees', () => {
    const connection = { service: 'gmail', address: 'owner@example.com', added: at } as const;

    expect(sender({ ...connection, name: 'Sam Example' })).toBe(
      'Sam Example <owner@example.com>, through Gmail',
    );
    expect(sender({ ...connection, name: '', service: 'resend' })).toBe(
      'owner@example.com, through Resend',
    );
  });
});

describe('unsent', () => {
  const whys = [
    ...(['none', 'locked', 'draft', 'signin', 'sender', 'limit', 'refused'] as const),
    ...(['offline', 'certificate', 'failed'] as const),
  ];
  // The reasons that a mark has too, and the two after which the email may be out.
  type Others = Exclude<Unmarked, 'failed'> | 'unsure' | 'unwritten';
  const missing: Exclude<Unsent, (typeof whys)[number] | Others>[] = [];

  it('says of every other reason that the email was not sent, for both kinds', () => {
    expect(missing).toEqual([]);
    for (const service of ['gmail', 'resend'] as const) {
      const said = whys.map((why) => unsent(service, why, null));
      expect(new Set(said).size).toBe(whys.length);
      for (const words of said) expect(words).toMatch(/^The email was not sent\. /);
    }
  });

  it('says why there is no connection to the server', () => {
    expect(unsent('gmail', 'offline', null)).toBe(
      'The email was not sent. GritShip got no connection to Gmail. Check your internet connection, then try again.',
    );
  });

  it('says what usually ended an app password, and what may be wrong with a key', () => {
    expect(unsent('gmail', 'signin', null)).toBe(
      'The email was not sent. Gmail did not take the app password. Google ends all app passwords when you change the password of your account. Make a new one, go to Settings, and connect Gmail again.',
    );
    expect(unsent('resend', 'signin', null)).toBe(
      'The email was not sent. Resend did not take the API key. Look at resend.com/api-keys whether the key is there and may send. You can connect Resend again in Settings.',
    );
  });

  it('sends the user to Settings for a connection, and not to the AI tools', () => {
    for (const service of ['gmail', 'resend'] as const) {
      expect(unsent(service, 'none', null)).toContain('Go to Settings and connect it.');
      expect(unsent(service, 'locked', null)).toContain('go to Settings and connect');
      for (const why of whys) expect(unsent(service, why, null)).not.toContain('AI tools');
    }
  });

  it('tells the user where to look before a new try, when nobody can tell whether it went out', () => {
    expect(unsent('gmail', 'unsure', null)).toBe(
      'GritShip cannot tell whether this email went out. No clear answer came from Gmail. Look in the Sent folder of Gmail before you try again. If the email is there, press "I sent it". If it is not there, press "It did not go out".',
    );
    expect(unsent('resend', 'unsure', null)).toBe(
      'GritShip cannot tell whether this email went out. No clear answer came from Resend. Look at your emails at resend.com/emails before you try again. If the email is there, press "I sent it". If it is not there, press "It did not go out". For 23 hours after the first try you can also press "Send with Resend" again: Resend sends the same email only once.',
    );
    // The place to look is where the unclear try went, whatever was pressed now.
    expect(unsent('resend', 'unsure', 'gmail')).toBe(unsent('gmail', 'unsure', null));
    expect(unsent('gmail', 'unsure', 'gmail')).toBe(unsent('gmail', 'unsure', null));
  });

  it('warns of a second email when the first one is not on the record', () => {
    expect(unsent('gmail', 'unwritten', null)).toBe(
      'The email went out, but GritShip could not write that into the file signal.json. Do not send it again. Press "I sent it" when the file can be written.',
    );
  });

  it('says the same as for a mark where the reason is the same', () => {
    expect(unsent('gmail', 'closed', 'sent')).toBe(refusal('closed', 'sent'));
    expect(unsent('gmail', 'busy', null)).toBe(refusal('busy', null));
    expect(unsent('gmail', 'gone', null)).toBe(refusal('gone', null));
    expect(unsent('gmail', 'unknown', null)).toBe(refusal('unknown', null));
    expect(unsent('gmail', 'unreadable', null)).toBe(refusal('unreadable', null));
  });
});

describe('standing', () => {
  const tried = { at: '2026-12-24T21:05:00.000Z', through: 'gmail' } as const;
  const unclear = { text: unsent('gmail', 'unsure', null), problem: true };
  const offline = { text: unsent('gmail', 'offline', null), problem: true };

  it('says for as long as it stands on the record that nobody can tell whether an email went out', () => {
    // After the app was closed and opened again, no press is known.
    expect(standing(draft(1, { tried }), undefined)).toEqual([unclear]);
    expect(standing(draft(1, { tried }), unclear)).toEqual([unclear]);
    // The user said that it did not go out.
    expect(standing(draft(1), unclear)).toEqual([]);
    expect(standing(draft(1, { closed: sent }), unclear)).toEqual([]);
  });

  it('says what came of the last press, and keeps an older doubt beside it', () => {
    expect(standing(draft(1), undefined)).toEqual([]);
    expect(standing(draft(1), offline)).toEqual([offline]);
    expect(standing(draft(1, { tried }), offline)).toEqual([offline, unclear]);
  });
});

describe('sends', () => {
  it('lets a draft of an unclear try go again only where the server sends nothing twice', () => {
    const through = (service: 'gmail' | 'resend') =>
      draft(1, { tried: { at: '2026-12-24T21:05:00.000Z', through: service } });
    expect([sends(draft(1), 'gmail'), sends(draft(1), 'resend')]).toEqual([true, true]);
    expect([sends(through('gmail'), 'gmail'), sends(through('gmail'), 'resend')]).toEqual([
      false,
      false,
    ]);
    expect([sends(through('resend'), 'gmail'), sends(through('resend'), 'resend')]).toEqual([
      false,
      true,
    ]);
  });
});

describe('whom', () => {
  it('names the person, or the site when the page gave no name', () => {
    expect(whom(draft(1))).toBe('Sam Example');
    expect(whom(draft(1, { name: '' }))).toBe('site1.example.org');
  });
});

describe('label', () => {
  it('says why each kind of person is worth an email', () => {
    expect(label('link')).toBe('Could link to the product');
    expect(label('partner')).toBe('Fits together with the product');
  });
});

describe('verdict', () => {
  it('names what the user did with a draft', () => {
    expect(verdict('sent')).toBe('Sent');
    expect(verdict('dismissed')).toBe('Dismissed');
  });
});

describe('ending', () => {
  it('says what the user did with a draft, when, and that it is for good', () => {
    expect(ending(sent, 'UTC')).toBe(
      'Sent on 24 December 2026 at 21:05. Signal never proposes this person again.',
    );
    expect(ending(dismissed, 'UTC')).toBe(
      'Dismissed on 24 December 2026 at 21:05. Signal never proposes this person again.',
    );
    expect(ending(sent, 'Asia/Dhaka')).toContain('25 December 2026 at 03:05');
    // What GritShip sent itself is told apart from what the user says that they sent.
    expect(ending({ ...sent, through: 'gmail' }, 'UTC')).toMatch(/^Sent with Gmail on 2/);
    expect(ending({ ...sent, through: 'resend' }, 'UTC')).toMatch(/^Sent with Resend on 2/);
  });
});

describe('CAUTION', () => {
  it('says what GritShip did not check, and what the user should do before sending', () => {
    expect(CAUTION).toBe(
      'GritShip did not open this page and did not test the address. Look at the page before you send, and check that the address is there.',
    );
  });
});

describe('FINAL', () => {
  it('says what the two buttons do for good', () => {
    expect(FINAL).toBe(
      '"I sent it" and "Dismiss" cannot be taken back. After either one, Signal never proposes this person again.',
    );
  });
});

describe('split', () => {
  it('shows the drafts that wait, the newest first, and the others apart, the last closed first', () => {
    const shut = (day: number, as: 'sent' | 'dismissed' = 'sent') => ({
      closed: { at: `2026-12-${day}T09:00:00.000Z`, as },
    });
    const all = [
      draft(1),
      draft(2, shut(21)),
      draft(3),
      draft(4, shut(23, 'dismissed')),
      draft(5, shut(22)),
      draft(6),
    ];

    const { waiting, closed } = split(all);

    expect(waiting.map(({ id }) => id)).toEqual([6, 3, 1]);
    expect(closed.map(({ id }) => id)).toEqual([4, 5, 2]);
    // The list of the record stays as it is.
    expect(all.map(({ id }) => id)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(split([])).toEqual({ waiting: [], closed: [] });
  });
});

describe('tally', () => {
  it('counts the drafts that were sent or dismissed in words', () => {
    expect(tally(1)).toBe('One draft that was sent or dismissed');
    expect(tally(12)).toBe('12 drafts that were sent or dismissed');
  });
});

describe('keep', () => {
  const at = 'waiting/null';
  const [one, two, three] = [draft(1), draft(2), draft(3)];

  it('opens the draft of the address, or the first of the view', () => {
    const none = { at: '', id: null };

    expect(keep(none, { at, id: null }, [one, two], [two, one])).toEqual({ at, id: 2 });
    expect(keep(none, { at: 'waiting/1', id: 1 }, [one, two], [two, one]).id).toBe(1);
    // The app did not say yet what is there. Once it did, the address counts.
    const early = keep(none, { at: 'waiting/1', id: 1 }, [], []);
    expect(early.id).toBeNull();
    expect(keep(early, { at: 'waiting/1', id: 1 }, [one, two], [two, one]).id).toBe(1);
  });

  it('keeps it open when the list changes under it', () => {
    const held = { at, id: 2 };
    const gone = draft(2, { closed: dismissed });

    // The user dismissed it, and a run added a newer one. Both would put another in its place.
    expect(keep(held, { at, id: null }, [one, gone], [one])).toBe(held);
    expect(keep(held, { at, id: null }, [one, two, three], [three, two, one])).toBe(held);
  });

  it('opens another one at another address, or when it is gone', () => {
    const held = { at, id: 2 };

    expect(keep(held, { at: 'sent/null', id: null }, [one, two], [one]).id).toBe(1);
    expect(keep(held, { at, id: null }, [one], [one]).id).toBe(1);
    expect(keep(held, { at, id: null }, [], []).id).toBeNull();
  });
});

describe('fresh', () => {
  it('knows the drafts of the last run, and no others', () => {
    expect(fresh({ added: at }, good)).toBe(true);
    expect(fresh({ added: '2026-12-20T08:00:00.000Z' }, good)).toBe(false);
    expect(fresh({ added: at }, bad)).toBe(false);
    expect(fresh({ added: at }, null)).toBe(false);
  });
});

describe('told', () => {
  const line = (text: string, problem = false) => ({ text, problem });

  it('says that Signal never ran, and what a run would do', () => {
    expect(told(now(), 'UTC')).toEqual([line(NEVER), line(pledge(5, limits))]);
    expect(told(now({ signal: signal({ room: 2 }) }), 'UTC')).toEqual([
      line(NEVER),
      line(pledge(2, limits)),
    ]);
  });

  it('says how the last run ended, as a fault when it added nothing', () => {
    expect(told(now({ signal: signal({ last: good }) }), 'UTC')).toEqual([
      line(outcome(good, 'UTC')),
      line(pledge(5, limits)),
    ]);
    expect(told(now({ signal: signal({ last: bad }) }), 'UTC')).toEqual([
      line(outcome(bad, 'UTC'), true),
      line(pledge(5, limits)),
    ]);
  });

  it('says only that Signal is at work while it runs', () => {
    expect(told(now({ atWork: true }), 'UTC')).toEqual([line(AT_WORK)]);
    // What the run before came to is old news while a new one goes on.
    expect(told(now({ atWork: true, signal: signal({ last: bad }) }), 'UTC')).toEqual([
      line(AT_WORK),
    ]);
  });

  it('says in place of what a run would do why none can begin', () => {
    expect(told(now({ signal: signal({ last: good }), beacon: true }), 'UTC')).toEqual([
      line(outcome(good, 'UTC')),
      line(FOR_BEACON),
    ]);
    expect(told(now({ ai: ai(false, true) }), 'UTC')).toEqual([line(NEVER), line(NO_WEB)]);
  });

  it('does not say that Signal never ran when its record cannot be read', () => {
    const broken = signal({ readable: false, room: 0 });

    expect(told(now({ signal: broken }), 'UTC')).toEqual([line(BROKEN)]);
  });

  it('says what went wrong when the app could not be asked for a run', () => {
    const fault = 'That did not work: "boom". Try again.';

    expect(told(now({ signal: signal({ last: good }), fault }), 'UTC')).toEqual([
      line(outcome(good, 'UTC')),
      line(fault, true),
      line(pledge(5, limits)),
    ]);
  });
});

describe('aloud and aside', () => {
  const both = (known: Now) => [aloud(known, 'UTC'), aside(known, 'UTC')];
  const line = (text: string, problem = false) => ({ text, problem });

  it('put aside how a good run ended and what the next one would do', () => {
    expect(both(now())).toEqual([[], [line(NEVER), line(pledge(5, limits))]]);
    expect(both(now({ signal: signal({ last: good }) }))).toEqual([
      [],
      [line(outcome(good, 'UTC')), line(pledge(5, limits))],
    ]);
  });

  it('say in the open that Signal is at work, what failed, and why no run can begin', () => {
    const fault = 'That did not work.';

    expect(both(now({ atWork: true }))).toEqual([[line(AT_WORK)], []]);
    expect(both(now({ signal: signal({ last: bad }), fault }))).toEqual([
      [line(outcome(bad, 'UTC'), true), line(fault, true)],
      [line(pledge(5, limits))],
    ]);
    expect(both(now({ signal: signal({ last: good }), radar: true }))).toEqual([
      [line(FOR_RADAR)],
      [line(outcome(good, 'UTC'))],
    ]);
  });
});

describe('numbers', () => {
  const midnight = Date.parse('2026-12-25T00:00:00.000Z');
  const on = (day: number, more: Partial<Draft> = {}) => ({
    added: `2026-12-${day}T09:00:00.000Z`,
    ...more,
  });
  const of = (more: Partial<Signal>) =>
    numbers(signal(more), midnight).map(({ name, value, of, words }) => [name, value, of, words]);

  it('count the drafts that wait, those of today and those that were sent', () => {
    const all = [
      draft(1, on(24, { closed: sent })),
      draft(2, on(24, { closed: dismissed })),
      draft(3, on(24)),
      // It was dismissed since, and it still counts for the day on which it was written.
      draft(4, on(25, { closed: dismissed })),
      draft(5, on(25)),
    ];

    expect(of({ drafts: all })).toEqual([
      ['Drafts waiting for you', 2, 10, 'Signal stops writing at 10'],
      ['Written today', 2, 5, '5 a day at most'],
      ['Sent', 1, 3, '3 drafts that were sent or dismissed'],
    ]);
  });

  it('count a draft of a later day as one of today, as the limit does', () => {
    expect(of({ drafts: [draft(1, on(26))] })[1]).toEqual([
      'Written today',
      1,
      5,
      '5 a day at most',
    ]);
  });

  it('say that nothing was sent while no draft is closed', () => {
    expect(of({ drafts: [draft(1)] })[2]).toEqual([
      'Sent',
      0,
      undefined,
      'No draft was sent or dismissed yet',
    ]);
  });

  it('are not there when the record cannot be read', () => {
    expect(of({ readable: false })).toEqual([]);
  });
});

describe('the short words of a draft', () => {
  it('say what it asks for, and who it is for', () => {
    expect([asks('link'), asks('partner')]).toEqual(['A link', 'A partner']);
    expect(titled(draft(1))).toBe('Draft for Sam Example');
    expect(titled(draft(1, { name: '' }))).toBe('Draft for site1.example.org');
  });

  it('say in one line that a view is empty', () => {
    expect([none('waiting'), none('sent'), none('dismissed')]).toEqual([
      'No draft waits for you.',
      'No draft was sent yet.',
      'No draft was dismissed yet.',
    ]);
  });
});
