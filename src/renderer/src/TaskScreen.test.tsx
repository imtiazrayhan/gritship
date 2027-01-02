// One task, as text without a window: its parts, its comments, how far its change got, and what
// each button asks for. What Forge says of a change is tested in Work.test.tsx.
import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Forged, Note, Task } from '../../shared/board';
import type { Forge } from '../../shared/forge';
import type { ScheduledPull } from '../../shared/sentinel';
import type { Screen } from './desk';
import { helm, screen } from './agentsFixture';
import { OverviewScreen } from './OverviewScreen';
import { TaskScreen } from './TaskScreen';

// There is no window here to press in, so the buttons are kept as they are drawn.
const { pressed, keep } = vi.hoisted(() => {
  const pressed: ComponentProps<'button'>[] = [];
  type Make = (type: unknown, props: object, ...rest: unknown[]) => unknown;
  const keep =
    (make: Make): Make =>
    (type, props, ...rest) => {
      if (type === 'button') pressed.push(props);
      return make(type, props, ...rest);
    };
  return { pressed, keep };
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

const at = '2020-03-05T10:00:00';
const task: Task = {
  id: 9,
  key: 'title',
  title: 'Give the page a title',
  priority: 'p1',
  auto: true,
  why: 'The tab shows "Untitled".',
  evidence: 'Line 4 is empty.',
  todo: 'Write a title.\n\nPut the name first.',
  done: 'The page has a title.',
  added: '2020-03-01T10:00:00',
  by: 'claude',
};
const forged = {
  ok: true,
  at,
  by: 'claude',
  branch: 'gritship/task-9',
  folder: '~/work/task-9',
  files: [{ path: 'src/a.html', added: 1, removed: 1 }],
  more: 0,
  checks: { ran: true, at, steps: [{ name: 'test', ok: true, secs: 41, out: null }], left: [] },
} as Extract<Forged, { ok: true }>;
const pushed = { ok: true, at, commit: 'a'.repeat(40), base: 'main' } as const;

const names = [
  'close',
  'reopen',
  'comment',
  'editTask',
  'look',
  'forge',
  'beaconWork',
  'discard',
  'pull',
] as const;
const acts = Object.fromEntries(names.map((name) => [name, vi.fn()]));
beforeEach(() => names.forEach((name) => acts[name]?.mockClear()));

const drawn = (
  more: Partial<Task> | null = {},
  {
    forge = { task: null, step: null } as Forge,
    beacon = null as { work: Forge } | null,
    doing = {},
    said = {},
    models = {} as object | null,
    others = [] as Task[],
    work = [] as ScheduledPull[],
    one = undefined as object | undefined,
    release = null as { on: boolean; url: string } | null,
  } = {},
) => {
  pressed.length = 0;
  const board = more && {
    tasks: [{ ...task, ...more }, ...others],
    last: null,
    limits: { open: 40, run: 5 },
  };
  return renderToStaticMarkup(
    <TaskScreen
      {...({
        desk: { project: { name: 'thing', repo: 'https://github.com/o/thing', site: null }, acts },
        state: {
          facts: {
            board,
            helm: { on: !one, one, waits: [], ...(work.length && { sentinel: { work } }) },
            forge,
            beacon,
            agents: null,
            release,
          },
          doing,
          said,
        },
        ai: { models },
      } as unknown as Screen)}
      id={9}
    />,
  ).replaceAll('&quot;', '"');
};
const texts = () => pressed.map(({ children }) => children);
const press = (text: string) => {
  const button = pressed.find(({ children }) => children === text);
  if (!button?.onClick || button.disabled) throw new Error(`No button "${text}" to press.`);
  button.onClick({} as never);
};
const headings = (html: string) => [...html.matchAll(/<h2[^>]*>([^<]*)</g)].map(([, text]) => text);

describe('one task', () => {
  it('says what happens to the work folder before closing a task', () => {
    expect(drawn({ forged })).toContain('Your unpublished changes stay on this Mac');
    expect(drawn({ forged: { ...forged, pushed } })).toContain(
      'The copy on GitHub stays available',
    );
  });

  it('explains what Open PR shares while the fix is still local', () => {
    const one = { goal: 'Open docs', task: 9, phase: 'review', used: 5, limit: 6 };
    expect(drawn({ forged }, { one })).toContain('sends this branch to GitHub');
    expect(drawn({ forged: { ...forged, pushed } }, { one })).not.toContain(
      'sends this branch to GitHub',
    );
  });

  it('keeps AI retries inside the investigation and the owner in control of opening a PR', () => {
    const one = { goal: 'Open docs', task: 9, phase: 'review', used: 5, limit: 6 };
    const html = drawn({ forged }, { one });
    expect(html).toContain('Open PR');
    expect(html).not.toContain('Re-run Forge');
    expect(html).not.toContain('Revise with Forge');
    press('Open PR');
    expect(acts.forge).toHaveBeenCalledWith(9, 'push');
    const paused = drawn({ forged }, { one: { ...one, phase: 'stopped' } });
    expect(paused).toContain('href="#/p/thing" class="button primary">Resume in Today</a>');
    expect(() => press('Open PR')).toThrow();
  });

  it('requests another review from Harbor with the allowance shown for this fix', () => {
    const one = {
      goal: 'Open docs',
      task: task.id,
      phase: 'stopped',
      detail: 'The patch changed after review.',
      reviewAgain: true,
      used: 6,
      limit: 6,
    } as const;
    const view = screen({ helm: { ...helm, on: false, one } });
    const fix = { ...task, defect: true, forged } as const;
    const resume = vi.fn();
    view.desk.acts.resume = resume;
    const harbor = (item: Task) => {
      pressed.length = 0;
      view.state.facts.board = { ...view.state.facts.board!, tasks: [item] };
      return renderToStaticMarkup(<OverviewScreen {...view} />);
    };
    harbor(fix);
    press('Review again · 6 new starts');
    expect(resume).toHaveBeenCalledWith({ task: task.id, used: 6 });
    expect(harbor({ ...fix, forged: { ...forged, pushed } })).not.toContain('Review again');
    expect(harbor({ ...fix, closed: { at, as: 'done' } })).not.toContain('Review again');
    drawn(fix, { one: { ...one, phase: 'preparing' } });
    expect(() => press('Open PR')).toThrow();
  });

  it('lists a preview failure under its repair only for the matching PR revision', () => {
    const others: Task[] = [
      {
        ...task,
        id: 1,
        forged: { ...forged, pushed, opened: { ok: true, at, number: 14 } },
      },
    ];
    const plan = {
      id: 1,
      number: 14,
      head: pushed.commit,
      added: task.added,
      at,
      action: 'shared' as const,
      checks: ['build'],
    };
    const repair = { repairs: { script: 'build', out: null } };
    expect(drawn(repair, { others, work: [plan] })).toContain(
      '<dt>Affected tasks</dt><dd><p><a href="#/p/thing/tasks/1"',
    );
    expect(drawn(repair, { others, work: [{ ...plan, number: 15 }] })).not.toContain(
      'Affected tasks',
    );
  });

  it('links a repair to the tasks with that same failure on the base', () => {
    const affected: Task = {
      ...task,
      id: 1,
      title: 'Update docs',
      forged: {
        ...forged,
        checks: {
          ran: true,
          at,
          left: [],
          steps: [{ name: 'test', ok: false, secs: 1, out: null, alone: true }],
        },
      },
    };
    const others = [affected, { ...task, id: 2, forged }];
    const html = drawn({ repairs: { script: 'test', out: null } }, { others });
    expect(html).toContain('<dt>Affected tasks</dt>');
    expect(html).toContain('href="#/p/thing/tasks/1">#1 Update docs</a>');
    expect(html.match(/<dt>Affected tasks<\/dt><dd>(.*?)<\/dd>/)?.[1]).toBe(
      '<p><a href="#/p/thing/tasks/1">#1 Update docs</a></p>',
    );
    expect(drawn({ repairs: { script: 'build', out: null } }, { others })).not.toContain(
      'Affected tasks',
    );
    const passed = { at, commit: 'a'.repeat(40), passed: true };
    expect(drawn({ repairs: { script: 'test', out: null, base: passed } }, { others })).toContain(
      '<dt>Tasks to recheck</dt>',
    );
  });

  it('offers ordered initiatives only for eligible tasks and shows the blocking step', () => {
    const first = { ...task, id: 1, title: 'Build a demo' };
    const initiative = { title: 'Release demo', acceptance: 'Works offline.', steps: [1, 9] };
    expect(drawn({}, { others: [first] })).toContain('Start an initiative');
    expect(drawn({}, { others: [{ ...first, outside: { able: true } }] })).not.toContain(
      'Start an initiative',
    );
    const html = drawn({}, { others: [{ ...first, initiative }] });
    expect(html).toContain('Waiting for #1');
    expect(html).toContain(initiative.acceptance);
    expect(html).toContain('#1 Build a demo');
    expect(html).toContain('Waiting for passing checks');
    expect(html).not.toContain('Unlink steps');
    expect(drawn({ initiative: { ...initiative, steps: [9, 1] } }, { others: [first] })).toContain(
      'Unlink steps',
    );
  });
  it('shows every part of the task, and who it waits for', () => {
    const html = drawn();

    expect(html).toContain('Task 9. Broken or unsafe. From Radar.');
    expect(html).toContain('href="#/p/thing/tasks"');
    const parts = [...html.matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/g)].map(([, name, text]) => [
      name,
      text,
    ]);
    expect(parts).toEqual([
      ['Why it matters', '<p>The tab shows "Untitled".</p>'],
      ['What was seen', '<p>Line 4 is empty.</p>'],
      ['What to do', '<p>Write a title.</p><p>Put the name first.</p>'],
      ['Done when', '<p>The page has a title.</p>'],
    ]);
    expect(html).toContain('Forge could do this alone.');
    // A task of the user has perhaps only a title.
    expect(drawn({ by: 'you', why: '', evidence: '', done: '' }).match(/<dt>/g)).toHaveLength(1);
  });

  it('shows the sources of a new page: the claim, the address and the day of the check', () => {
    const source = {
      source: 'https://city-office.org/rent',
      passage: 'A room of ten square metres is the smallest one allowed.',
      claim: 'A room needs at least <b>ten</b> square metres.',
      sourceDate: '2020-02-01',
      limits: '',
      checked: '2020-03-04',
    };
    const html = drawn({ sources: [source, { ...source, claim: 'Another one.' }] });

    expect(html).toContain(
      '<dt>Sources from the web</dt><dd><p>A room needs at least &lt;b&gt;ten&lt;/b&gt; square metres.',
    );
    expect(html).toContain('https://city-office.org/rent · Checked Wednesday 4 March 2020');
    expect(html).toContain('Another one.');
    // The page of the app leads nowhere else.
    expect(html).not.toContain('href="https://city-office.org');
    for (const none of [drawn(), drawn({ sources: [] })]) expect(none).not.toContain('Sources');
  });

  it('shows what a check printed that fails without any change, as text', () => {
    const html = drawn({ repairs: { script: 'test', out: 'Error: no <b>Electron</b>\u001b[31m' } });

    expect(html).toContain('Task 9. Broken or unsafe. From Forge.');
    expect(html).toContain(
      '<dt>What the check printed</dt><dd><pre tabindex="0" aria-label="What the check printed">Error: no &lt;b&gt;Electron&lt;/b&gt;',
    );
    // Without a printout there is no such part.
    expect(drawn({ repairs: { script: 'test', out: null } })).not.toContain(
      'What the check printed',
    );
    expect(drawn()).not.toContain('What the check printed');
  });

  it('shows the latest default branch result separately from earlier failure output', () => {
    const result = (commit: string | null, passed: boolean) =>
      drawn({ repairs: { script: 'test', out: 'Earlier error', base: { at, commit, passed } } });
    const fixed = result(pushed.commit, true);
    expect(fixed).toContain('Passed on aaaaaaaa');
    expect(fixed).toContain('Previous failure output');
    expect(fixed).toContain('Earlier error');
    expect(result(pushed.commit, false)).toContain('Failed on aaaaaaaa');
    expect(result(null, false)).toContain('No conclusive result');
  });

  it('shows what was written under it, with who wrote it and when', () => {
    const notes: Task['notes'] = [
      { at: '2020-03-04T18:02:00', text: 'Use the <b>name</b>.' },
      { at: '2020-03-04T18:10:00', text: 'Which name?', by: 'helm', asks: true },
    ];
    const html = drawn({ notes });
    const written = [...html.matchAll(/<li class="said">(.*?)<\/li>/g)].map(([, note = '']) =>
      note.split(/<[^>]*>/).filter(Boolean),
    );

    expect(written).toEqual([
      ['You', 'Wednesday 4 March 2020, 18:02', 'Use the &lt;b&gt;name&lt;/b&gt;.'],
      ['Helm', 'Wednesday 4 March 2020, 18:10', 'Which name?'],
    ]);
    expect(html).toContain('Question for you');
    expect(html).toContain('Helm reads your comment in its next round');
    expect(html).toMatch(/<button type="submit"[^>]*disabled=""[^>]*>Add the comment</);
  });

  describe('the answers to choose from', () => {
    const mine = { at, text: 'Add an export.' };
    const choices = ['Every week', 'Only the open one'];
    const asks = { at, text: 'Which weeks?', by: 'helm', asks: true, choices } as const;
    const offered = (notes: Note[], more: Partial<Task> = {}, now = {}) => {
      drawn({ ...more, notes }, now);
      return pressed.filter(({ children }) => choices.includes(String(children)));
    };

    it('stand under the question, and a click sends one as the comment', () => {
      const html = drawn({ notes: [mine, { ...asks, choices: [...choices] }] });

      expect(html).toMatch(
        /<p>Which weeks\?<\/p><div [^>]*role="group"[^>]*><button[^>]*>Every week<\/button><button[^>]*>Only the open one<\/button><\/div><\/li>/,
      );
      press('Only the open one');
      expect(acts.comment?.mock.calls).toEqual([[9, 'Only the open one']]);
      // The filled button of the screen stays the only one.
      const same = pressed.filter(({ children }) => choices.includes(String(children)));
      expect(same.map(({ type, className }) => [type, className])).toEqual([
        ['button', 'button'],
        ['button', 'button'],
      ]);
      // An own answer can be written as before.
      expect(html).toContain('<label for="comment">Your comment</label>');
    });

    it('stand only under the newest question, while it waits for an answer', () => {
      const question: Note = { ...asks, choices: [...choices] };
      const plain: Note = { at, text: 'Which name?', by: 'helm', asks: true };

      expect(offered([mine, question])).toHaveLength(2);
      // What Forge wrote since then answers nothing.
      expect(offered([question, { at, text: 'I began.', by: 'forge' }])).toHaveLength(2);
      // Of two questions, only the newer one still waits.
      const newer: Note = { ...question, choices: ['Every week', 'None'] };
      expect(offered([question, mine, newer]).map(({ children }) => children)).toEqual([
        'Every week',
      ]);
      expect(texts()).toContain('None');
      expect(offered([question, mine])).toHaveLength(0);
      expect(offered([question, mine, plain])).toHaveLength(0);
      expect(offered([question, mine, { at, text: 'Done.', by: 'helm' }])).toHaveLength(0);
      expect(offered([question], { closed: { at, as: 'done' } })).toHaveLength(0);
      expect(offered([plain])).toHaveLength(0);
    });

    it('cannot be pressed while a comment is on its way, and stay in their place', () => {
      const question: Note = { ...asks, choices: [...choices] };
      const off = offered([question], {}, { doing: { task: 9 } });

      expect(off.map(({ disabled }) => disabled)).toEqual([true, true]);
    });
  });

  it('closes an open task in two ways, and opens a closed one again', () => {
    drawn();
    press('Done');
    press('Not wanted');
    expect(acts.close?.mock.calls).toEqual([
      [9, 'done'],
      [9, 'unwanted'],
    ]);

    const html = drawn({ closed: { at, as: 'done' } });
    expect(html).toContain('Closed as done on 5 March 2020');
    expect(texts()).not.toContain('Done');
    press('Open again');
    expect(acts.reopen).toHaveBeenCalledWith(9);
  });

  it('approves a manual work area for one task without changing the project defaults', () => {
    const html = drawn({ auto: true, approval: true, area: 'features' });
    expect(html).toContain('Needs approval');
    expect(html).toContain('New features');
    press('Approve and run Forge');
    expect(acts.forge).toHaveBeenCalledExactlyOnceWith(9, 'code');
    expect(acts.editTask).not.toHaveBeenCalled();
  });

  const proposal = { auto: false, outside: { able: true } };
  it('approves just the code task and starts Forge without closing it or changing autopilot', () => {
    const html = drawn(proposal);
    expect(html).toContain('Needs approval');
    expect(html).toContain('Approval starts Forge on this task only.');
    expect(texts()).not.toContain('Run Forge on this');
    press('Approve and run Forge');
    expect(acts.forge).toHaveBeenCalledExactlyOnceWith(9, 'code');
    expect(acts.beaconWork).not.toHaveBeenCalled();
    expect(acts.close).not.toHaveBeenCalled();
    expect(acts.editTask).not.toHaveBeenCalled();
  });

  it('shows release consequences or the reason approval is disabled beside the action', () => {
    const notice = (html: string) => html.split('</header>')[1]?.split('<section')[0];
    expect(
      notice(drawn(proposal, { release: { on: true, url: 'https://example.org/' } })),
    ).toContain('Auto-deploy is on.');
    expect(notice(drawn(proposal, { models: null }))).toContain('No AI tool is ready.');
    expect(notice(drawn(proposal, { forge: { task: 4, step: 'code' } }))).toContain(
      'Forge works on task 4',
    );
    expect(notice(drawn(proposal, { doing: { task: 9 } }))).toContain('Saving');
  });

  it('offers Beacon approval for content, including an older page proposal after a missed start', () => {
    drawn({ ...proposal, kind: 'content' }, { forge: { task: 7, step: 'code' } });
    press('Approve and run Beacon');
    drawn({
      ...proposal,
      agent: 'growth',
      forged: { ok: false, worker: 'beacon', at, why: 'later', detail: null },
    });
    press('Approve and run Beacon');
    expect(acts.beaconWork?.mock.calls).toEqual([[9], [9]]);
    expect(acts.forge).not.toHaveBeenCalled();
    expect(acts.editTask).not.toHaveBeenCalled();
  });

  it('keeps approval unavailable during a lock, and separate from declining, working or reviewing a change', () => {
    const approval = () => pressed.find(({ children }) => children === 'Approve and run Forge');
    for (const state of [
      { models: null },
      { forge: { task: 7, step: 'code' } as Forge },
      { doing: { task: 9 } },
    ]) {
      drawn(proposal, state);
      expect(approval()?.disabled).toBe(true);
    }
    drawn(proposal);
    press('Not wanted');
    expect(acts.close).toHaveBeenCalledWith(9, 'unwanted');
    expect(acts.forge).not.toHaveBeenCalled();
    drawn(proposal, { forge: { task: 9, step: 'code' } });
    expect(approval()).toBeUndefined();
    drawn({ ...proposal, forged: { ok: false, at, why: 'blocked', detail: null } });
    expect(texts()).toContain('Run Forge on this');
    expect(approval()).toBeUndefined();
    for (const more of [
      { forged },
      { outside: { able: false } },
      { closed: { at, as: 'unwanted' as const } },
    ]) {
      drawn({ ...proposal, ...more });
      expect(approval()).toBeUndefined();
    }
  });

  it('has Forge begin on a task without a change, and shows no steps for it', () => {
    const html = drawn();

    expect(headings(html)).toEqual(['Task', 'Change', 'Comments']);
    expect(html).not.toContain('How far the change got');
    press('Run Forge on this');
    expect(acts.forge).toHaveBeenCalledWith(9, 'code');
    // What Forge does is said before it is asked.
    expect(html).toContain('has an AI change the code for this task');
  });

  it('shows how far a change got, and asks for the right thing with each button', () => {
    const html = drawn({ forged });
    const steps = [...html.matchAll(/<li class="(done|now|bad|open)">(.*?)<\/li>/g)].map(
      ([, state, step = '']) => [state, ...step.split(/<[^>]*>/).filter(Boolean)],
    );

    expect(steps).toEqual([
      ['done', 'Change', '1 file'],
      ['done', 'Checks', 'Passed'],
      ['open', 'Code review', 'Not yet'],
      ['open', 'Pull request', 'Not yet'],
      ['open', 'Release', 'Off'],
    ]);
    expect(headings(html)).toEqual(['Task', 'Change', 'Checks', 'GitHub', 'Comments']);
    expect(html).toContain('passed in 41 s');
    press('Commit and push the branch');
    press('Run the checks again');
    press('Re-run Forge');
    expect(acts.forge?.mock.calls).toEqual([
      [9, 'push'],
      [9, 'checks'],
      [9, 'code'],
    ]);

    drawn({ forged: { ...forged, pushed, opened: { ok: true, at, number: 12 } } });
    press('Open pull request 12');
    expect(acts.pull).toHaveBeenCalledWith(9);
  });

  it('has Forge go on with a change that a check fails because of, and not with any other', () => {
    const broke = (more: object = {}) => ({
      ...forged,
      checks: {
        ran: true,
        at,
        steps: [{ name: 'test', ok: false, secs: 41, out: 'FAIL a.test.ts', ...more }],
        left: [],
      },
    });

    drawn({ forged: broke() as Forged });
    press('Fix and recheck');
    expect(acts.forge?.mock.calls).toEqual([[9, 'fix']]);
    // The buttons that were there stay: the checks alone, and the work from its start.
    expect(texts()).toEqual(expect.arrayContaining(['Run the checks again', 'Re-run Forge']));

    // A check that fails without the change too is nothing that Forge can correct on it.
    drawn({ forged: broke({ alone: true }) as Forged });
    expect(texts()).not.toContain('Have Forge correct it');
    drawn({ forged });
    expect(texts()).not.toContain('Have Forge correct it');
    // Not on a task that Forge may not take.
    drawn({ forged: broke() as Forged, auto: false });
    expect(texts()).not.toContain('Have Forge correct it');
  });

  it('says what goes on while Forge works on it, and lets nothing else begin', () => {
    const html = drawn({}, { forge: { task: 9, step: 'code' } });

    expect(html).toContain('Forge is at work on this task.');
    expect(html).toMatch(/<li class="now">.*?Change.*?Running/);
    expect(texts()).toEqual([
      'Done',
      'Not wanted',
      'Edit',
      'Forge is at work…',
      'Add the comment',
      'Send & Ask Helm now',
    ]);
    expect(pressed.find(({ children }) => children === 'Forge is at work…')?.disabled).toBe(true);
  });

  it('starts saved owner tasks without granting automatic eligibility', () => {
    const html = drawn({ by: 'you', auto: false });
    expect(html).toContain('Start now');
    expect(html).toContain('keeps the change on this Mac');
    press('Start now');
    expect(acts.forge).toHaveBeenCalledWith(9, 'code', 'local');
    expect(acts.editTask).not.toHaveBeenCalled();
    drawn({ by: 'you', auto: false, kind: 'content' });
    press('Start now');
    expect(acts.beaconWork).toHaveBeenCalledWith(9, 'local');
    expect(drawn({ by: 'you', auto: false, outside: { able: false } })).not.toContain('Start now');
    expect(drawn({ by: 'claude', auto: false })).not.toContain('Start now');
  });

  it('checks Forge for a manual start after a failed Beacon task becomes code', () => {
    const code: Partial<Task> = {
      by: 'you',
      auto: false,
      kind: 'code',
      forged: { ok: false, worker: 'beacon', at, why: 'failed', detail: null },
    };
    const idle = drawn(code, { beacon: { work: { task: 7, step: 'code' } } });
    expect(idle).not.toContain('Beacon is working on task 7');
    press('Start now');
    expect(acts.forge).toHaveBeenCalledExactlyOnceWith(9, 'code', 'local');

    const busy = drawn(code, { forge: { task: 7, step: 'code' } });
    expect(busy).toContain('Forge is working on task 7');
    expect(pressed.find(({ children }) => children === 'Start now')?.disabled).toBe(true);

    drawn(code, { beacon: { work: { task: 9, step: 'code' } } });
    expect(texts()).not.toContain('Start now');
  });

  it('keeps the option to start a saved task visible outside the settings disclosure', () => {
    const html = drawn({ by: 'you', auto: false });
    expect(html.split('<summary>Task settings')[0]).toContain('Ready for Autopilot');
    expect(html).toMatch(/<summary>How to check this task<\/summary>.*Objective/);
    expect(html).not.toContain('Run Forge on this');
    expect(drawn({ by: 'you', auto: true })).toContain('Run Forge on this');
    expect(drawn({ by: 'you', auto: false, outside: { able: false } })).not.toContain(
      'Ready for Autopilot',
    );
  });

  it('puts the purpose first, separates task settings and explains the review destination', () => {
    const html = drawn({ forged });
    expect(html).toContain('Review queue');
    expect(html).toMatch(
      /Why it matters.*<summary>Task settings<\/summary>.*aria-label="Task type"/,
    );
  });

  it('shows inline priority, Forge-ready toggle, Edit button, Send & Ask Helm now, and Next waiting link', () => {
    const second: Task = { ...task, id: 10, auto: false, title: 'Another broken thing' };
    pressed.length = 0;
    const html = renderToStaticMarkup(
      <TaskScreen
        {...({
          desk: {
            project: { name: 'thing', repo: 'https://github.com/o/thing', site: null },
            acts,
          },
          state: {
            facts: {
              board: { tasks: [task, second], last: null, limits: { open: 40, run: 5 } },
              helm: { on: true, waits: [] },
              forge: { task: null, step: null },
              beacon: null,
              agents: null,
              release: null,
            },
            doing: {},
            said: {},
          },
          ai: { models: {} },
        } as unknown as Screen)}
        id={9}
      />,
    );
    expect(html).toContain('Next waiting →');
    expect(html).toContain('href="#/p/thing/tasks/10"');
    expect(html).toContain('aria-label="Priority"');
    expect(html).toContain('Forge can do this alone');
    expect(texts()).toContain('Edit');
    expect(texts()).toContain('Send & Ask Helm now');
  });

  it('leads from each task that waits to the next one, and from the last to the first', () => {
    const own = (id: number, more: Partial<Task> = {}): Task => ({
      ...task,
      id,
      auto: false,
      ...more,
    });
    const next = (id: number, tasks: Task[]) => {
      const facts = {
        board: { tasks, last: null, limits: { open: 40, run: 5 } },
        ...{ helm: { on: true, waits: [] }, forge: { task: null, step: null } },
        ...{ beacon: null, agents: null, release: null },
      };
      const html = renderToStaticMarkup(
        <TaskScreen
          {...({
            desk: { project: { name: 'thing', repo: 'https://github.com/o/thing' }, acts },
            state: { facts, doing: {}, said: {} },
            ai: { models: {} },
          } as unknown as Screen)}
          id={id}
        />,
      );
      return /href="([^"]*)">Next waiting/.exec(html)?.[1];
    };
    const at = (id: number) => `#/p/thing/tasks/${id}`;
    const three = [own(9), own(10), own(11)];
    // The list has the newest first.
    expect([11, 10, 9].map((id) => next(id, three))).toEqual([at(10), at(9), at(11)]);
    expect(next(9, [own(9)])).toBeUndefined();
    // One that does not wait any more leads to the first that does.
    const done = own(10, { closed: { at: '2020-03-06T10:00:00', as: 'done' } });
    expect(next(10, [own(9), done, own(11)])).toBe(at(11));
  });

  it('says why Forge cannot begin', () => {
    const off = () => pressed.find(({ children }) => children === 'Run Forge on this')?.disabled;

    expect(drawn({}, { forge: { task: 7, step: 'code' } })).toContain(
      'Forge works on task 7 of this project now.',
    );
    expect(off()).toBe(true);
    expect(drawn({}, { doing: { read: 'read' } })).toContain(
      'Forge waits while GritShip reads the project.',
    );
    expect(off()).toBe(true);
    drawn({}, { models: null });
    expect(off()).toBe(true);
  });

  it('turns the buttons off while a change of the user is on its way', () => {
    drawn({ forged }, { doing: { task: 9 } });
    expect(pressed.every(({ disabled }) => disabled)).toBe(true);
  });

  it('says what was refused, and names another task that it is about', () => {
    expect(drawn({}, { said: { task: { at: 9, text: 'It is closed.' } } })).toContain(
      '<p class="note problem">It is closed.</p>',
    );
    expect(drawn({}, { said: { task: { at: 7, text: 'It is closed.' } } })).toContain(
      '>Task 7. It is closed.</p>',
    );
  });

  it('has its title before the app said what is there, and says why when it cannot', () => {
    expect(drawn(null)).toContain('Task 9</h1>');
    expect(drawn(null)).toContain('Looking…');
    expect(drawn(null, { said: { radar: 'It broke.' } })).toContain('It broke.');
    expect(drawn(null, { said: { radar: 'It broke.' } })).not.toContain('Looking…');
  });

  it('says what came of a look of Helm that was asked for here', () => {
    const helm = (problem: boolean) => ({ said: { helm: { text: 'Helm looked.', problem } } });
    expect(drawn({}, helm(false))).toContain('<p class="note">Helm looked.</p>');
    expect(drawn({}, helm(true))).toContain('<p class="note problem">Helm looked.</p>');
  });

  it('reruns a Forge change with Beacon after the task becomes content', () => {
    const content: Partial<Task> = { kind: 'content', forged };
    drawn(content, { forge: { task: 7, step: 'code' } });
    press('Re-run Beacon');
    expect(acts.beaconWork).toHaveBeenCalledExactlyOnceWith(9);
    expect(acts.forge).not.toHaveBeenCalled();
    const push = pressed.find(({ children }) => children === 'Commit and push the branch');
    expect(push?.disabled).toBe(true);

    const html = drawn(content, { beacon: { work: { task: 7, step: 'code' } } });
    expect(html).toContain('Beacon works on task 7 of this project now.');
    expect(pressed.find(({ children }) => children === 'Re-run Beacon')?.disabled).toBe(true);
    press('Run the checks again');
    expect(acts.forge).toHaveBeenCalledExactlyOnceWith(9, 'checks');

    drawn(content, { beacon: { work: { task: 9, step: 'code' } } });
    expect(texts()).not.toContain('Re-run Beacon');
    expect(texts()).not.toContain('Run the checks again');
  });

  it('reruns a Beacon change with Forge after the task becomes code', () => {
    // After release the rerun is the primary action in the header.
    const code: Partial<Task> = {
      kind: 'code',
      forged: {
        ...forged,
        worker: 'beacon',
        pushed,
        released: { ...pushed, url: '', test: 'unmonitored' },
      },
    };
    drawn(code, { beacon: { work: { task: 7, step: 'code' } } });
    press('Re-run Forge');
    expect(acts.forge).toHaveBeenCalledExactlyOnceWith(9, 'code');
    expect(acts.beaconWork).not.toHaveBeenCalled();

    const html = drawn(code, { forge: { task: 7, step: 'code' } });
    expect(html).toContain('Forge works on task 7 of this project now.');
    expect(pressed.find(({ children }) => children === 'Re-run Forge')?.disabled).toBe(true);
    press('Run the checks again');
    expect(acts.forge).toHaveBeenLastCalledWith(9, 'checks');
  });

  it('shows the work of Beacon on its own change after the task became a code task', () => {
    const facts = {
      board: { tasks: [{ ...task, kind: 'code', forged: { ...forged, worker: 'beacon' } }] },
      ...{ helm: { on: true, waits: [] }, forge: { task: null, step: null } },
      ...{ beacon: { work: { task: 9, step: 'checks' } }, agents: null, release: null },
    };
    const html = renderToStaticMarkup(
      <TaskScreen
        {...({
          desk: {
            project: { name: 'thing', repo: 'https://github.com/o/thing' },
            acts: { ...acts, stop: () => {} },
          },
          state: { facts, doing: {}, said: {} },
          ai: { models: {} },
        } as unknown as Screen)}
        id={9}
      />,
    );
    expect(html).toContain('>Stop jobs in this project</button>');
    expect(html).toContain('GritShip runs the checks of the project on a copy of this change now');
    expect(html).not.toContain('Re-run Forge');
  });

  it('shows a Stop button while Forge is working on this task', () => {
    const stop = vi.fn();
    pressed.length = 0;
    const html = renderToStaticMarkup(
      <TaskScreen
        {...({
          desk: {
            project: { name: 'thing', repo: 'https://github.com/o/thing', site: null },
            acts: { ...acts, stop },
          },
          state: {
            facts: {
              board: { tasks: [task], last: null, limits: { open: 40, run: 5 } },
              helm: { on: true, waits: [] },
              forge: { task: 9, step: 'code' },
              beacon: null,
              agents: null,
              release: null,
            },
            doing: {},
            said: {},
          },
          ai: { models: {} },
        } as unknown as Screen)}
        id={9}
      />,
    );
    expect(html).toContain('>Stop jobs in this project</button>');
    press('Stop jobs in this project');
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('routes content tasks to Beacon and keeps Beacon enabled even while Forge is busy on a code task', () => {
    const html = drawn(
      { kind: 'content', title: 'Write pricing FAQ' },
      { forge: { task: 7, step: 'code' } },
    );

    expect(html).toContain('Beacon could do this alone.');
    expect(html).toContain('Beacon can do this alone');
    expect(html).toContain('aria-label="Task type"');
    expect(html).toContain('<option value="content" selected="">Content (Beacon)</option>');
    expect(html).not.toContain('Forge works on task 7');
    press('Run Beacon on this');
    expect(acts.beaconWork).toHaveBeenCalledWith(9);
    expect(acts.forge).not.toHaveBeenCalled();
  });

  it('shows Beacon working state and Stop button while Beacon works on a content task', () => {
    const stop = vi.fn();
    pressed.length = 0;
    const html = renderToStaticMarkup(
      <TaskScreen
        {...({
          desk: {
            project: { name: 'thing', repo: 'https://github.com/o/thing', site: null },
            acts: { ...acts, stop },
          },
          state: {
            facts: {
              board: {
                tasks: [{ ...task, kind: 'content' }],
                last: null,
                limits: { open: 40, run: 5 },
              },
              helm: { on: true, waits: [] },
              forge: { task: null, step: null },
              beacon: {
                last: null,
                topics: null,
                running: false,
                limits: { run: 3, waiting: 3 },
                work: { task: 9, step: 'code' },
              },
              agents: null,
              release: null,
            },
            doing: {},
            said: {},
          },
          ai: { models: {} },
        } as unknown as Screen)}
        id={9}
      />,
    );

    expect(html).toContain('Beacon is at work on this task.');
    expect(html).toContain('Beacon is at work…');
    expect(html).toContain('>Stop jobs in this project</button>');
    expect(html).toMatch(/<li class="now">.*?Change.*?Running/);
  });
});

it('shows Radar’s actual repository assessment, separately from merge and deployment', () => {
  const review = {
    at,
    revision: 'a'.repeat(40),
    state: 'unmet' as const,
    evidence: 'The app still needs a network.',
  };
  const html = drawn(
    {
      initiative: { title: 'Offline', acceptance: 'Run without a network', steps: [9, 10], review },
      forged: { ...forged, pushed, released: { ...pushed, url: '', test: 'unmonitored' } },
    },
    { others: [{ ...task, id: 10 }] },
  );
  expect(html).toContain('Shared goal unmet');
  expect(html).toContain(review.evidence);
  expect(html).toContain('Merged · deployment unconfirmed');
  expect(html).toContain('Objective · Build');
  expect(html).not.toContain('Deployment confirmed');
});

it('shows the default branch receipt separately from an available site with no revision', () => {
  const html = drawn({
    forged: {
      ...forged,
      pushed,
      released: {
        ...pushed,
        url: 'https://example.org',
        test: 'held',
        deployment: { at, revision: null },
      },
    },
  });
  expect(html).toContain('Pushed to the default branch · deployment unconfirmed');
  expect(html).not.toContain('Deployment confirmed');
});

it('shows a pending window and then a non-causal observation for the linked task', async () => {
  const { Evidence } = await import('./Evidence');
  const state = {
    start: at,
    end: at,
    focus: 'Build' as const,
    reason: '',
    weeks: [],
    objectives: [],
    lessons: [],
  };
  const metric = { task: 9, metric: 'errors' as const, title: 'Errors', baseline: 12, event: at };
  const result = (after?: number) =>
    renderToStaticMarkup(
      <Evidence task={task} strategy={{ ...state, observations: [{ ...metric, after }] }} />,
    );
  expect(result()).toContain('at least 1 day after');
  expect(result(3)).toContain('Baseline 12 → 3. Other changes may have affected this result.');
});
