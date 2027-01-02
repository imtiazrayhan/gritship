import { expect, it, vi } from 'vitest';
import * as page from './pressFixture';
import { screen, task } from './agentsFixture';
import { OverviewScreen } from './OverviewScreen';
import { Watch } from './ReviewQueue';
import { waitingDecisions } from './counting';
import { TasksScreen } from './TasksScreen';
import { TaskScreen } from './TaskScreen';
vi.mock('react', async (real) => (await import('./pressFixture')).holding(await real()));
vi.mock('react/jsx-dev-runtime', async (real) =>
  (await import('./pressFixture')).keeping(await real()),
);
it('keeps a clean result in Work and asks before starting a different action', async () => {
  page.reset();
  const view = screen();
  const goal = 'Complete checkout';
  const resume = vi.fn();
  view.desk.acts.resume = resume;
  const result = {
    goal,
    used: 2,
    detail: 'No failure found in checkout.',
    at: '2026-12-20T08:00:00.000Z',
  };
  view.state.facts.helm = {
    ...view.state.facts.helm!,
    on: false,
    one: { ...result, limit: 6, phase: 'clean' },
    results: [result],
  };
  const work = page.drawn(<TasksScreen {...view} tab="open" />);
  expect(work).toContain('Scan results');
  expect(work).not.toContain('0 of 40 tasks open');
  expect(work).toContain(goal);
  expect(work).toContain(result.detail);
  expect(work).toContain('2 of 6 AI tool starts');
  page.reset();
  const today = <OverviewScreen {...view} />;
  page.drawn(today);
  const input = page.part('input', (p) => p.name === 'next-goal');
  await page.does(input, 'onChange', '  Reset a password  ');
  page.drawn(today);
  expect(resume).not.toHaveBeenCalled();
  await page.does(
    page.part('form', (p) => p.className === 'another-action'),
    'onSubmit',
  );
  expect(resume).toHaveBeenCalledExactlyOnceWith(undefined, {
    previous: goal,
    goal: 'Reset a password',
  });
  page.reset();
});

const forged = {
  ok: true as const,
  by: 'claude' as const,
  at: '2026-12-20T08:00:00.000Z',
  branch: 'change',
  folder: 'change',
  files: [],
  more: 0,
};
it('returns from a review to the same filter without putting the search in a URL', async () => {
  const view = screen();
  view.state.facts.board = {
    ...view.state.facts.board!,
    tasks: [task(9, { title: 'Fix the login', forged })],
  };
  const list = <TasksScreen {...view} tab="waiting" />;
  page.drawn(list);
  await page.does(
    page.part('input', (p) => p.type === 'search'),
    'onChange',
    'login',
  );
  page.drawn(list);
  const row = page.part('a', (p) => p.className === 'line');
  await page.does(row, 'onClick');
  page.reset();
  expect(page.drawn(<TaskScreen {...view} id={9} />)).toContain(
    'href="#/p/thing/tasks?tab=waiting"',
  );
  page.reset();
  const back = page.drawn(list);
  expect(back).toContain('value="login"');
  expect(back).not.toMatch(/href="[^"]+login/);
  page.reset();
  expect(page.drawn(<TasksScreen {...screen()} tab="waiting" />)).not.toContain('value="login"');
});

it('records a choice from Today without starting another run and reports the result', async () => {
  page.reset();
  const view = screen();
  const note = {
    by: 'helm' as const,
    at: forged.at,
    asks: true as const,
    text: 'Which one?',
    choices: ['Keep both', 'Choose one'],
  };
  view.state.facts.board = { ...view.state.facts.board!, tasks: [task(11, { notes: [note] })] };
  const comment = vi.fn(async () => true);
  view.desk.acts.comment = comment;
  const watch = <Watch {...view} waits={waitingDecisions(view.state.facts)} />;
  page.drawn(watch);
  await page.press('Keep both');
  expect(comment).toHaveBeenCalledWith(11, 'Keep both');
  expect(page.drawn(watch)).toContain('Answer saved on task #11');
  page.reset();
});
