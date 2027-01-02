// What the user typed in each form, after a change of the screen and after it was sent. There is no
// window here, so each form is drawn, and its fields and buttons are kept as they are drawn.
import type { ComponentProps, ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Drafted } from '../../shared/mail';
import type { Screen } from './desk';
import { Write } from './Chat';
import { DraftsScreen } from './DraftsScreen';
import { MailboxScreen, Talk } from './MailboxScreen';
import { NewTaskScreen } from './NewTaskScreen';
import { TaskScreen } from './TaskScreen';
import { forget, spot, useTyped, without } from './typed';

const { parts, keep } = vi.hoisted(() => {
  const parts: { type: string; props: Record<string, unknown> }[] = [];
  type Make = (type: unknown, props: object, ...rest: unknown[]) => unknown;
  const keep =
    (make: Make): Make =>
    (type, props, ...rest) => {
      if (typeof type === 'string') parts.push({ type, props: { ...props } });
      return make(type, props, ...rest);
    };
  return { parts, keep };
});
type Make = Parameters<typeof keep>[0];
vi.mock('react/jsx-dev-runtime', async (real) => {
  const runtime = await real<{ jsxDEV: Make }>();
  return { ...runtime, jsxDEV: keep(runtime.jsxDEV) };
});
vi.mock('react/jsx-runtime', async (real) => {
  const runtime = await real<{ jsx: Make; jsxs: Make }>();
  return { ...runtime, jsx: keep(runtime.jsx), jsxs: keep(runtime.jsxs) };
});

const at = '2026-12-20T09:00:00.000Z';
const task = {
  id: 9,
  title: 'Fix the login',
  priority: 'p2',
  auto: true,
  why: 'It fails.',
  evidence: '',
  todo: 'Look at it.',
  done: '',
  added: at,
  by: 'claude',
  forged: {
    ok: true,
    at,
    by: 'claude',
    branch: 'gritship/task-9',
    folder: '~/work/task-9',
    files: [{ path: 'src/a.ts', added: 1, removed: 0 }],
    more: 0,
  },
};
const draft = {
  id: 5,
  kind: 'link',
  site: 'site.example.org',
  name: 'Pat',
  email: 'pat@site.example.org',
  page: 'https://site.example.org/contact',
  why: 'A list.',
  subject: 'A tool',
  body: 'Hello.',
  added: at,
  by: 'claude',
};
const opened = {
  ok: true,
  subject: 'Your shop',
  from: 'me@example.com',
  to: 'kim@example.org',
  messages: [],
};

/** What the app says to each thing that is sent. A test changes one of them. */
const acts = {
  tell: vi.fn(async (): Promise<number | null> => 4),
  addTask: vi.fn(async (): Promise<number | null> => 22),
  comment: vi.fn(async () => true),
  editTask: vi.fn(async () => true),
  editDraft: vi.fn(async () => true),
  draftReply: vi.fn(async (): Promise<Drafted | null> => ({ ok: true, text: 'Hello Kim.' })),
  reply: vi.fn(async () => true),
  look: vi.fn(),
  forge: vi.fn(),
  reveal: vi.fn(),
};
const screen = (project = 'thing', tasks: object[] = [task]) =>
  ({
    desk: { project: { name: project, repo: 'https://github.com/o/thing' }, acts },
    state: {
      facts: {
        board: { tasks, last: null, limits: { open: 40, run: 5 } },
        helm: { on: true, waits: [] },
        forge: { task: null, step: null },
        beacon: null,
        release: null,
        signal: { drafts: [draft], last: null, readable: true, limits: { day: 5, waiting: 10 } },
        mail: [],
        agents: null,
        chats: {
          chats: [],
          directions: [],
          readable: true,
          limits: { message: 2000, messages: 100 },
        },
      },
      doing: {},
      said: {},
      posted: {},
      mailbox: { gmail: { ok: true, conversations: [] } },
      talks: { 'gmail/77': opened, 'gmail/78': opened },
    },
    ai: { models: {} },
  }) as unknown as Screen;

const drawn = (what: ReactElement) => {
  parts.length = 0;
  return renderToStaticMarkup(what);
};
type Part = ComponentProps<'textarea'> & ComponentProps<'form'> & ComponentProps<'button'>;
const part = (type: string, is: (props: Record<string, unknown>) => boolean = () => true) => {
  const found = parts.find((one) => one.type === type && is(one.props));
  if (!found) throw new Error(`No such ${type} is drawn.`);
  return found.props as unknown as Part;
};
const type = (field: Part, value: string) =>
  field.onChange?.({ target: { value, checked: false } } as never);
const send = async (form: Part) => {
  form.onSubmit?.({ preventDefault() {} } as never);
  // The app answers, and then the form is emptied.
  await new Promise((done) => setTimeout(done));
};
const press = (text: string) => {
  const button = part('button', ({ children }) => children === text);
  if (button.disabled) throw new Error(`The button "${text}" is off.`);
  button.onClick?.({} as never);
};

const stored = vi.fn();
beforeEach(() => {
  vi.stubGlobal('location', { hash: '#/p/thing' });
  vi.stubGlobal('localStorage', { setItem: stored });
  vi.stubGlobal('sessionStorage', { setItem: stored });
});
afterEach(() => {
  // An answer to a mail and the words of a draft are among these. The app keeps no mail on the Mac.
  expect(stored).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('what the user typed', () => {
  it('is there for the next one who asks, apart from that of another form', () => {
    const form = (at: string) => {
      let form: ReturnType<typeof useTyped<string>> = ['', () => {}];
      const Form = () => {
        form = useTyped(at, '');
        return null;
      };
      renderToStaticMarkup(<Form />);
      return form;
    };
    const one = spot('thing', 'task', 1);
    const [, put] = form(one);
    put('Hello');
    expect(form(one)[0]).toBe('Hello');
    expect(form(spot('thing', 'task', 11))[0]).toBe('');
    expect(form(spot('other', 'task', 1))[0]).toBe('');
    // The screen that sent it can be gone by now.
    put(without('Hello', ''));
    expect(form(one)[0]).toBe('');
    // What was typed while it was on its way was not sent.
    put('Next');
    put(without('Hello', ''));
    expect(form(one)[0]).toBe('Next');
    put('');
  });

  it('goes with its project, and that of another project stays', () => {
    const form = (at: string) => {
      let form: ReturnType<typeof useTyped<string>> = ['', () => {}];
      const Form = () => {
        form = useTyped(at, '');
        return null;
      };
      renderToStaticMarkup(<Form />);
      return form;
    };
    const [task, chat, other] = [spot('thing', 'task', 1), spot('thing', 'chat'), spot('thing 2')];
    for (const at of [task, chat, other]) form(at)[1]('Hello');

    forget('thing');

    expect([task, chat, other].map((at) => form(at)[0])).toEqual(['', '', 'Hello']);
    forget('thing 2');
  });

  it('in a chat stays until the message was taken', async () => {
    const chat = (project = 'thing', goes: ComponentProps<typeof Write>['goes'] = { chat: 4 }) => (
      <Write {...screen(project)} goes={goes} name="Radar" />
    );
    drawn(chat());
    type(part('textarea'), 'Look at the login');
    expect(drawn(chat())).toContain('>Look at the login</textarea>');
    expect(drawn(chat('thing', { chat: 5 }))).not.toContain('Look at the login');
    expect(drawn(chat('other'))).not.toContain('Look at the login');

    drawn(chat());
    acts.tell.mockResolvedValueOnce(null);
    await send(part('form'));
    expect(drawn(chat())).toContain('>Look at the login</textarea>');
    await send(part('form'));
    expect(acts.tell).toHaveBeenCalledTimes(2);
    expect(drawn(chat())).not.toContain('Look at the login');
  });

  it('in a new chat stays when another agent is chosen for it', () => {
    const chat = (who: 'helm' | 'forge') => <Write {...screen()} goes={{ who }} name={who} />;
    drawn(chat('helm'));
    type(part('textarea'), 'Who are you?');
    expect(drawn(chat('forge'))).toContain('>Who are you?</textarea>');
  });

  it('completes mentions in Team Chat without sending until the owner submits', async () => {
    const form = <Write {...screen('crew')} goes={{ who: 'team' }} name="Team Chat" />;
    drawn(form);
    type(part('textarea'), 'Review @fo');
    expect(drawn(form)).toContain('aria-label="Mention an agent"');
    part(
      'button',
      ({ children }) => Array.isArray(children) && children.includes('Forge'),
    ).onClick?.({} as never);
    expect(drawn(form)).toContain('>Review @Forge </textarea>');
    expect(acts.tell).not.toHaveBeenCalled();
    type(part('textarea'), 'Review @Forge and @Beacon');
    drawn(form);
    await send(part('form'));
    expect(acts.tell).toHaveBeenCalledWith({ who: 'team' }, 'Review @Forge and @Beacon');
    type(part('textarea'), 'developer@fo');
    expect(drawn(form)).not.toContain('aria-label="Mention an agent"');
    forget('crew');
  });

  it.each(['board', 'auto', 'now'])(
    'uses only the selected timing for a new task (%s)',
    async (timing) => {
      const form = <NewTaskScreen {...screen('timing-' + timing)} />;
      drawn(form);
      type(
        part('input', ({ id }) => id === 'own-title'),
        'Fix checkout',
      );
      const choice = (value: string) =>
        part('input', (p) => p.name === 'timing' && p.value === value);
      drawn(form);
      type(choice('now'), 'now');
      drawn(form);
      type(choice(timing), timing);
      const html = drawn(form);
      expect(html.match(/type="radio"/g)).toHaveLength(3);
      expect(html.match(/checked=""/g)).toHaveLength(1);
      expect(html.includes('Add &amp; start Forge')).toBe(timing === 'now');
      expect(acts.addTask).not.toHaveBeenCalled();
      await send(part('form'));
      expect(acts.addTask).toHaveBeenCalledOnce();
      expect(acts.editTask).toHaveBeenCalledTimes(timing === 'auto' ? 1 : 0);
      expect(acts.forge).toHaveBeenCalledTimes(timing === 'now' ? 1 : 0);
    },
  );

  it.each(['busy', 'disconnected'])(
    'can still save a task when immediate work is unavailable (%s)',
    async (reason) => {
      const props = screen('blocked-' + reason);
      if (reason === 'busy') props.state.facts.forge = { task: 8, step: 'code' };
      else props.ai.models = null;
      const form = <NewTaskScreen {...props} />;
      drawn(form);
      type(
        part('input', ({ id }) => id === 'own-title'),
        'Fix checkout',
      );
      drawn(form);
      type(
        part('input', (p) => p.value === 'now'),
        'now',
      );
      expect(drawn(form)).toContain(
        reason === 'busy' ? 'Forge is working on task 8' : 'Connect an AI tool',
      );
      expect(part('button', (p) => p.type === 'submit').disabled).toBe(true);
      await send(part('form'));
      expect(acts.addTask).not.toHaveBeenCalled();
      type(
        part('input', (p) => p.value === 'board'),
        'board',
      );
      drawn(form);
      await send(part('form'));
      expect(acts.addTask).toHaveBeenCalledOnce();
      expect(acts.editTask).not.toHaveBeenCalled();
      expect(acts.forge).not.toHaveBeenCalled();
      forget('blocked-' + reason);
    },
  );

  it('shows which agent will work and the release setting before a task starts', () => {
    const props = screen('timing-content');
    props.state.facts.helm!.on = false;
    props.state.facts.release = { on: true } as NonNullable<Screen['state']['facts']['release']>;
    const form = <NewTaskScreen {...props} />;
    drawn(form);
    type(
      part('select', (p) => p.id === 'own-kind'),
      'content',
    );
    drawn(form);
    type(
      part('input', (p) => p.value === 'auto'),
      'auto',
    );
    expect(drawn(form)).toContain('Autopilot is paused');
    type(
      part('input', (p) => p.value === 'now'),
      'now',
    );
    const start = drawn(form);
    expect(start).toContain('Add &amp; start Beacon');
    expect(start).toContain('Automatic releases are on');
    expect(start).toContain('keep the change on this Mac for your review');
    forget('timing-content');
  });

  it('for a new task stays, with what was chosen for it, until the task was added', async () => {
    const form = <NewTaskScreen {...screen()} />;
    drawn(form);
    type(
      part('input', ({ id }) => id === 'own-title'),
      'Fix it',
    );
    type(
      part('select', ({ id }) => id === 'own-priority'),
      'p1',
    );
    expect(drawn(form)).toContain('value="Fix it"');
    expect(drawn(form)).toContain('<option value="p1" selected="">');

    acts.addTask.mockResolvedValueOnce(null);
    await send(part('form'));
    expect(drawn(form)).toContain('value="Fix it"');
    await send(part('form'));
    expect(acts.addTask).toHaveBeenLastCalledWith({ title: 'Fix it', todo: '', priority: 'p1' });
    expect(drawn(form)).not.toContain('Fix it');
    expect(drawn(form)).toContain('<option value="p2" selected="">');
  });

  it('under a task stays until the comment was added', async () => {
    const form = <TaskScreen {...screen()} id={9} />;
    const field = () => part('textarea', ({ id }) => id === 'comment');
    drawn(form);
    type(field(), 'Use a link');
    drawn(form);
    expect(field().value).toBe('Use a link');

    const comment = () => part('form', ({ className }) => className === 'body words');
    acts.comment.mockResolvedValueOnce(false);
    await send(comment());
    drawn(form);
    expect(field().value).toBe('Use a link');
    await send(comment());
    drawn(form);
    expect(field().value).toBe('');
  });

  it('under a task stays when an answer of Helm is chosen in its place', async () => {
    const notes = [{ at, text: 'Which?', by: 'helm', asks: true, choices: ['A link', 'A button'] }];
    const form = <TaskScreen {...screen('thing', [{ ...task, notes }])} id={9} />;
    const field = () => part('textarea', ({ id }) => id === 'comment');
    drawn(form);
    type(field(), 'Neither, because');
    drawn(form);
    press('A button');
    await new Promise((done) => setTimeout(done));

    expect(acts.comment.mock.calls).toEqual([[9, 'A button']]);
    drawn(form);
    expect(field().value).toBe('Neither, because');
    type(field(), '');
  });

  it('in the parts of a task stays, and only what was changed there is saved', async () => {
    const form = (now = task) => <TaskScreen {...screen('thing', [now])} id={9} />;
    const value = (id: string) =>
      parts.find(({ props }) => props['id'] === `edit-${id}`)?.props['value'];
    drawn(form());
    press('Edit');
    drawn(form());
    expect(value('title')).toBe('Fix the login');
    type(
      part('input', ({ id }) => id === 'edit-title'),
      'Fix the sign-in',
    );
    // Helm changed another part meanwhile.
    drawn(form({ ...task, todo: 'Look at the log.' }));
    expect([value('title'), value('todo')]).toEqual(['Fix the sign-in', 'Look at the log.']);

    await send(part('form', (props) => props['aria-label'] === 'Edit task'));
    expect(acts.editTask).toHaveBeenCalledWith(9, { title: 'Fix the sign-in' });
    drawn(form());
    expect(value('title')).toBeUndefined();
  });

  it('for a change to correct stays until the agent got it', async () => {
    const form = <TaskScreen {...screen()} id={9} />;
    const field = () => part('textarea', ({ id }) => id === 'revise-9');
    drawn(form);
    press('Revise with Forge');
    drawn(form);
    type(field(), 'Keep the padding');
    drawn(form);
    expect(field().value).toBe('Keep the padding');
    expect(drawn(form)).toContain('Forge goes on with the change that is here now.');

    const note = () => part('form', ({ className }) => className === 'words revise-box');
    acts.comment.mockResolvedValueOnce(false);
    await send(note());
    drawn(form);
    expect(field().value).toBe('Keep the padding');
    await send(note());
    expect(acts.forge).toHaveBeenCalledWith(9, 'revise');
    drawn(form);
    expect(field).toThrow();
  });

  it('as an answer to a mail stays at its conversation until it went out', async () => {
    const box = (id: string) => <MailboxScreen {...screen()} talk={{ service: 'gmail', id }} />;
    drawn(box('77'));
    type(part('textarea'), 'Thank you');
    expect(drawn(box('78'))).not.toContain('Thank you');
    expect(drawn(box('77'))).toContain('>Thank you</textarea>');

    acts.reply.mockResolvedValueOnce(false);
    await send(part('form'));
    expect(drawn(box('77'))).toContain('>Thank you</textarea>');
    await send(part('form'));
    expect(drawn(box('77'))).not.toContain('Thank you');
  });

  it('drafts only on request, then sends only the edited words on a separate press', async () => {
    const box = (id: string) => <MailboxScreen {...screen()} talk={{ service: 'gmail', id }} />;
    drawn(box('77'));
    expect(acts.draftReply).not.toHaveBeenCalled();
    press('Draft reply');
    expect(drawn(box('77'))).toContain('Drafting');
    await Promise.resolve();
    expect(acts.draftReply).toHaveBeenCalledExactlyOnceWith('gmail', '77');
    expect(acts.reply).not.toHaveBeenCalled();
    expect(drawn(box('78'))).not.toContain('Hello Kim.');
    expect(drawn(box('77'))).toContain('>Hello Kim.</textarea>');
    expect(part('button', (props) => props.children === 'Draft reply').disabled).toBe(true);
    type(part('textarea'), 'Hello Kim, thank you.');
    drawn(box('77'));
    await send(part('form'));
    expect(acts.reply).toHaveBeenCalledExactlyOnceWith(
      'gmail',
      '77',
      opened.to,
      'Hello Kim, thank you.',
    );
    expect(drawn(box('77'))).not.toContain('Hello Kim');
  });

  it('keeps words typed during drafting and never moves them to a different recipient', async () => {
    const props = screen();
    const box = () => <MailboxScreen {...props} talk={{ service: 'gmail', id: '77' }} />;
    drawn(box());
    press('Draft reply');
    type(part('textarea'), 'My own answer');
    await Promise.resolve();
    expect(drawn(box())).toContain('>My own answer</textarea>');
    expect(acts.reply).not.toHaveBeenCalled();
    props.state.talks = { 'gmail/77': { ...opened, ok: true, to: 'other@example.org' } };
    expect(drawn(box())).not.toContain('My own answer');
    forget('thing');
  });

  it('leaves the box empty when the user types and clears it before the draft arrives', async () => {
    const box = () => <MailboxScreen {...screen()} talk={{ service: 'gmail', id: '77' }} />;
    drawn(box());
    press('Draft reply');
    type(part('textarea'), 'A start');
    type(part('textarea'), '');
    await Promise.resolve();
    drawn(box());
    expect(part('textarea').value).toBe('');
    expect(part('button', (props) => props.children === 'Draft reply').disabled).toBe(false);
    expect(acts.reply).not.toHaveBeenCalled();
  });

  it('offers a retry or manual answer when no low-cost model is ready', async () => {
    const box = () => <MailboxScreen {...screen()} talk={{ service: 'gmail', id: '77' }} />;
    acts.draftReply.mockResolvedValueOnce({ ok: false, why: 'ai' });
    drawn(box());
    press('Draft reply');
    await Promise.resolve();
    expect(drawn(box())).toContain('No low-cost model');
    expect(part('textarea').value).toBe('');
    expect(part('button', (props) => props.children === 'Draft reply').disabled).toBe(false);
    type(part('textarea'), 'Thanks!');
    expect(drawn(box())).not.toContain('No low-cost model');
    expect(part('button', (props) => props.children === 'Send answer').disabled).toBe(false);
    forget('thing');
  });

  const write = (more: Partial<ComponentProps<typeof Talk>> = {}) =>
    drawn(
      <Talk
        at={(field, from, to) => spot('writing', field, 'gmail/77', from, to)}
        service="gmail"
        opened={{ ...opened, ok: true }}
        show={undefined}
        busy={false}
        said={undefined}
        draft={acts.draftReply}
        send={acts.reply}
        {...more}
      />,
    );

  it('takes optional instructions for one draft and uses a shipped update only on request', async () => {
    write();
    expect(() => press('Draft fix update')).toThrow('No such button');
    type(
      part('textarea', ({ 'aria-label': label }) => label === 'Reply instructions'),
      'Offer a free account.',
    );
    write();
    press('Draft reply');
    await Promise.resolve();
    expect(acts.draftReply).toHaveBeenCalledWith({
      kind: 'reply',
      instructions: 'Offer a free account.',
    });
    expect(write()).not.toContain('Offer a free account.');
    type(part('textarea'), '');
    write({ shipped: 9 });
    press('Draft fix update');
    await Promise.resolve();
    expect(acts.draftReply).toHaveBeenLastCalledWith({ kind: 'shipped', task: 9 });
    expect(write()).toContain('>Hello Kim.</textarea>');
    expect(acts.reply).not.toHaveBeenCalled();
    forget('writing');
  });

  it('forgets unused instructions only after a successful manual reply', async () => {
    write();
    type(part('textarea'), 'Can you try again?');
    type(
      part('textarea', ({ 'aria-label': label }) => label === 'Reply instructions'),
      'Offer a discount.',
    );
    write();
    acts.reply.mockResolvedValueOnce(false);
    await send(part('form'));
    expect(write()).toContain('Offer a discount.');
    await send(part('form'));
    expect(write()).not.toContain('Offer a discount.');
    forget('writing');
  });

  it('previews rewrites, keeps the signature local and waits for a choice before sending', async () => {
    const show = () => write({ signature: 'Best,\nMorgan' });
    show();
    type(part('textarea'), 'Thanks for your note.');
    show();
    press('Add signature');
    expect(show()).toContain('>Thanks for your note.\n\nBest,\nMorgan</textarea>');
    expect(show()).not.toContain('Add signature');
    for (const [label, kind] of [
      ['Shorter', 'shorter'],
      ['Friendlier', 'friendlier'],
      ['More professional', 'professional'],
    ] as const) {
      press(label);
      await Promise.resolve();
      expect(acts.draftReply).toHaveBeenLastCalledWith({ kind, text: 'Thanks for your note.' });
      expect(show()).toContain('>Thanks for your note.\n\nBest,\nMorgan</textarea>');
      expect(part('button', ({ children }) => children === 'Send answer').disabled).toBe(true);
      if (kind === 'professional') press('Use rewrite');
      else press('Keep original');
      show();
    }
    expect(part('textarea').value).toBe('Hello Kim.\n\nBest,\nMorgan');
    expect(acts.reply).not.toHaveBeenCalled();
    forget('writing');
  });

  it('drops a late rewrite if the owner kept editing', async () => {
    write();
    type(part('textarea'), 'Thanks.');
    write();
    press('Shorter');
    type(part('textarea'), 'I have a new question.');
    await Promise.resolve();
    expect(write()).not.toContain('Use rewrite');
    expect(part('textarea').value).toBe('I have a new question.');
    forget('writing');
  });

  it('shows a summary and next step outside the composer only for the same version of the conversation', async () => {
    const show = (date = at) =>
      write({
        opened: {
          ...opened,
          ok: true,
          messages: [{ own: false, text: 'Help', date, name: 'Kim', address: opened.to }],
        },
      });
    acts.draftReply.mockResolvedValueOnce({
      ok: true,
      text: 'Needs help.',
      action: 'Ask what happened.',
    });
    show();
    type(part('textarea'), 'Still writing.');
    press('Summarize');
    await Promise.resolve();
    expect(acts.draftReply).toHaveBeenCalledWith({ kind: 'summary' });
    expect(show()).toContain('Needs help.');
    expect(show()).toContain('Ask what happened.');
    expect(part('textarea').value).toBe('Still writing.');
    expect(show('2026-12-21T09:00:00.000Z')).not.toContain('Needs help.');
    expect(acts.reply).not.toHaveBeenCalled();
    forget('writing');
  });

  it('in a draft of Signal stays until it was saved, and goes with Cancel', async () => {
    const form = <DraftsScreen {...screen()} tab="waiting" id={5} />;
    drawn(form);
    press('Edit');
    drawn(form);
    type(part('textarea'), 'Hello Pat.');
    expect(drawn(form)).toContain('>Hello Pat.</textarea>');
    press('Cancel');
    expect(drawn(form)).not.toContain('Hello Pat.');

    press('Edit');
    drawn(form);
    type(part('textarea'), 'Dear Pat.');
    drawn(form);
    acts.editDraft.mockResolvedValueOnce(false);
    await send(part('form'));
    expect(drawn(form)).toContain('>Dear Pat.</textarea>');
    await send(part('form'));
    expect(acts.editDraft).toHaveBeenLastCalledWith(5, { subject: 'A tool', body: 'Dear Pat.' });
    expect(drawn(form)).not.toContain('Dear Pat.');
  });
});
