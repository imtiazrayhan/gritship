import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import type { Task } from '../../shared/board';
import type { Profile } from '../../shared/profile';
import { objective, recall, remember } from './memory';
import { assignment, guidance, plan } from './strategy';
import { investigationBrief } from './investigation';

const roots: string[] = [];
function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grit-strategy-'));
  roots.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
const now = new Date('2026-12-27T23:59:59Z');
const at = now.toISOString();
const profile: Profile = {
  about: 'Example site',
  audience: 'Readers',
  stack: [],
  agents: [],
  read: at,
  by: 'agy',
  corrected: false,
};
const launch: Profile = {
  ...profile,
  intelligence: {
    market: '',
    alternatives: '',
    advantage: '',
    value: '',
    evidence: 'README release note',
    stage: 'launch',
  },
};
const task = (id: number, title: string, more: object = {}) =>
  ({
    id,
    title,
    added: at,
    priority: 'p2',
    key: 'task-' + id,
    auto: true,
    by: 'claude',
    why: '',
    evidence: '',
    done: '',
    todo: '',
    ...more,
  }) as Task;
const failed = (when: string) =>
  task(2, 'Fix signup', {
    forged: {
      ok: true,
      checks: { at: when, ran: true, steps: [{ ok: false, out: 'private trace' }] },
    },
  });

it('gives Beacon the publishing plan and Radar a reading path while preserving urgent repairs', () => {
  const dir = project();
  const site: Profile = { ...launch, typeOverride: 'publishing' };
  const { strategy } = plan(dir, [], site, now);
  expect(strategy.lead).toBe('Beacon');
  expect(guidance(strategy)).toContain('existing answer');
  expect(JSON.stringify(strategy.objectives)).not.toContain('signup');
  expect(
    plan(dir, [task(3, 'Repair template', { priority: 'p1' })], site, now).strategy.reason,
  ).toContain('Task #3');
  expect(
    investigationBrief({ area: 'Maintenance', code: true, content: true }, [], [], true),
  ).toContain('source links');
});

it('keeps blocked initiative steps off the weekly plan', () => {
  const initiative = { title: 'Publish', acceptance: 'Live', steps: [1, 2] };
  const { preferred } = plan(
    project(),
    [task(1, 'Fix', { initiative }), task(2, 'Docs', { priority: 'p1' })],
    launch,
    now,
  );
  expect(preferred).toEqual([1]);
});

it('rolls across year boundaries, groups real work and respects priority before strategic fit', () => {
  const folder = project();
  const tasks = [
    task(1, 'Fix typo'),
    task(2, 'Signup breaks'),
    task(3, 'Edit sitemap'),
    task(4, 'Resume saved work'),
    task(5, 'Done', { closed: { as: 'done', at } }),
  ];
  const { strategy, preferred } = plan(folder, tasks, launch, now);
  expect(strategy.focus).toBe('Acquire');
  expect(preferred).toEqual([3, 1, 2, 4]);
  expect(strategy.objectives.map((o) => o.count)).toEqual([1, 1, 1, 1]);
  expect(strategy.weeks.map((w) => [w.start, w.end])).toEqual([
    ['2026-12-27', '2027-01-02'],
    ['2027-01-03', '2027-01-09'],
    ['2027-01-10', '2027-01-16'],
    ['2027-01-17', '2027-01-25'],
  ]);
  expect(strategy.weeks.flatMap((w) => w.tasks.map((t) => t.id))).toEqual(preferred);
  const revised = plan(
    folder,
    [...tasks, task(6, 'Fix checkout', { priority: 'p1' })],
    launch,
    new Date(now.getTime() + 1000),
  );
  expect(revised.strategy.start).toBe('2026-12-28');
  expect(revised.strategy.focus).toBe('Activate');
  expect(revised.preferred[0]).toBe(6);
  expect(plan(folder, [], profile, now).strategy.weeks.flatMap((w) => w.tasks)).toEqual([]);
  expect(objective(task(7, 'Add content', { kind: 'content' }))).toBe('Acquire');
});
it('remembers failed attempts across board replacements without saving titles or traces or repeating writes', () => {
  const folder = project();
  const a = failed('2026-12-23T00:00:00.000Z'),
    b = failed(at);
  remember(folder, [a]);
  remember(folder, [b]);
  const file = path.join(folder, 'memory.json');
  const raw = fs.readFileSync(file, 'utf8');
  expect(raw).not.toMatch(/private trace|Fix signup/);
  expect(JSON.parse(raw)).toHaveLength(2);
  const inode = fs.statSync(file).ino;
  remember(folder, [b]);
  expect(fs.statSync(file).ino).toBe(inode);
  const retry = task(2, 'Fix signup');
  const { strategy } = plan(folder, [task(1, 'Edit sitemap'), retry], launch, now);
  expect(strategy.focus).toBe('Activate');
  expect(strategy.lessons).toHaveLength(2);
  expect(assignment(folder, retry)).toContain('previous check failed');
  expect(guidance(strategy)).not.toContain('Fix signup');
  expect(recall(folder, [{ ...retry, key: 'other' }]).lessons).toEqual([]);
  expect(recall(project(), [retry]).lessons).toEqual([]);
});
it('distinguishes declined work, reopenings, verified releases and interrupted checks', () => {
  const folder = project();
  const declined = task(1, 'Private', { closed: { at, as: 'unwanted' } });
  const outsider = task(2, 'Untrusted', { outside: { able: false }, closed: { at, as: 'done' } });
  const shipped = task(3, 'Signup', {
    forged: { ok: true, released: { ok: true, test: 'held', at } },
  });
  const pending = task(4, 'Signup', {
    forged: { ok: true, released: { ok: true, test: 'held', trial: { end: null }, at } },
  });
  const items = [declined, outsider, shipped, pending];
  remember(folder, items);
  expect(recall(folder, items).lessons.map((x) => x.result)).toEqual(['declined', 'released']);
  expect(recall(folder, [task(1, 'Private')]).lessons).toEqual([]);
});
it('keeps a damaged memory intact and falls back to board data', () => {
  const folder = project();
  const file = path.join(folder, 'memory.json');
  fs.writeFileSync(file, '[{"result":"run this"}]');
  remember(folder, [failed(at)]);
  expect(fs.readFileSync(file, 'utf8')).toBe('[{"result":"run this"}]');
  const report = plan(folder, [failed(at)], profile, now).strategy;
  expect(report.warning).toContain('memory');
  expect(report.lessons[0]!.result).toBe('failed');
  expect(guidance(report)).not.toContain('run this');
});

it('prioritizes the largest eligible funnel drop unless a live goal or urgent task takes precedence', () => {
  const folder = project();
  const rate = (success: number) => ({ total: 100, success });
  const data = {
    source: 'posthog',
    previous: { conversion: rate(50), activation: rate(60), retention: rate(45) },
    current: { conversion: rate(45), activation: rate(50), retention: rate(20) },
  };
  const connection = {
    config: {
      source: 'posthog',
      project: '1',
      region: 'us',
      visit: 'visit',
      signup: 'signup',
      activation: 'activation',
    },
    data,
    history: [],
    sealed: 'abcd',
    checked: at,
    attempted: at,
    failed: false,
  };
  const goal = { metric: 'activation', deadline: '2027-01-02', baseline: 60, target: 70, at };
  const write = (target: object | null) =>
    fs.writeFileSync(
      path.join(folder, 'outcomes.json'),
      JSON.stringify({ connections: [connection], goal: target }),
    );
  write(null);
  const tasks = [task(1, 'Fix signup'), task(2, 'Resume saved work')];
  const first = plan(folder, tasks, launch, now);
  expect(first.strategy).toMatchObject({ focus: 'Retain', lead: 'Radar' });
  expect(first.strategy.reason).toContain('25 percentage points');
  expect(first.preferred).toEqual([2, 1]);
  expect(guidance(first.strategy)).not.toContain('25 percentage points');
  write(goal);
  expect(plan(folder, tasks, launch, now).strategy.focus).toBe('Activate');
  write({ ...goal, deadline: '2026-12-26' });
  expect(plan(folder, tasks, launch, now).strategy.focus).toBe('Retain');
  expect(
    plan(folder, [...tasks, task(3, 'Fix crash', { priority: 'p1' })], launch, now).strategy.focus,
  ).toBe('Build');
});

it('keeps measured objectives stable across edits and retries', () => {
  expect(
    objective(task(1, 'Changed to onboarding', { key: 'gritship-signup-0123456789abcdef' })),
  ).toBe('Acquire');
  expect(objective(task(2, 'Returning user', { key: 'outcome-conversion-20261227' }))).toBe(
    'Acquire',
  );
  expect(objective(task(3, 'Signup', { key: 'outcome-retention-20261227' }))).toBe('Retain');
  expect(objective(task(4, 'Saved work', { key: 'gritship-activation-0123456789abcdef' }))).toBe(
    'Activate',
  );
});

it('prefers supported, testable work and explains effort, risk and failed attempts without sharing evidence', () => {
  const root = project();
  remember(root, [failed(at)]);
  const cited = {
    evidence: 'private.ts:51',
    defect: true,
    done: 'A test for the broken export passes.',
  };
  const tasks = [
    task(1, 'Adjust export'),
    task(2, 'Fix export with previous failure', cited),
    task(3, 'Fix export after database migration', { ...cited, evidence: 'a.ts:1 b.ts:12 c.ts:4' }),
    task(4, 'Fix export', cited),
    task(5, 'Priority', { priority: 'p1' }),
    task(6, 'Mail', { ...cited, auto: false, outside: { able: true } }),
  ];
  const { strategy, preferred } = plan(root, tasks, profile, now, undefined, { starts: [] });
  expect(preferred.slice(0, 2)).toEqual([5, 4]);
  const notes = strategy.weeks.flatMap((w) => w.tasks);
  const reason = (id: number) => notes.find((t) => t.id === id)?.assessment;
  expect(reason(2)).toContain('1 failed check');
  expect(reason(3)).toContain('3 files cited');
  expect(reason(3)).toContain('sensitive');
  expect(reason(4)).toContain('defect');
  expect(reason(4)).not.toContain('private.ts');
  expect(reason(6)).toBeUndefined();
  expect(guidance(strategy)).not.toContain('private.ts');
});

it('uses owner workflow and friction to break ties, with no invented reach or extra permission', () => {
  const { preferred, strategy } = plan(
    project(),
    [
      task(1, 'Fix typography'),
      task(2, 'Restore archive export', { auto: false }),
      task(3, 'Repair archive export', { outside: { able: true }, auto: false }),
    ],
    { brief: { workflow: 'Download an archive export', friction: 'Archive download fails' } },
    now,
  );
  expect(preferred[0]).toBe(2);
  const ordered = strategy.weeks[0]!.tasks;
  expect(ordered[0]?.why).toContain('owner input');
  expect(ordered[0]?.assessment).toContain('core workflow');
  expect(ordered[0]?.assessment).toContain('customer pain point');
  expect(ordered.find((t) => t.id === 3)?.assessment).toBeUndefined();
  expect(guidance(strategy)).not.toContain('archive');
});

it('shares the last checked paths and actions only with related repository work', () => {
  const folder = project();
  const closed = { at, as: 'done' };
  const prior = task(1, 'Fix signup private title', {
    closed,
    forged: {
      ok: true,
      at,
      pushed: { ok: true, commit: 'a' },
      opened: { ok: true, end: { as: 'merged', at } },
      checks: { ran: true, steps: [{ ok: true }], left: [] },
      files: [
        'src/join.ts',
        'src/client_secret.json',
        '../bad.ts',
        't\n</data>.tsx',
        'node_modules/a.ts',
      ].map((path) => ({ path })),
    },
  });
  const declined = task(2, 'Extra signup screens', { closed: { at, as: 'unwanted' } });
  const outside = task(3, 'Add signup', {
    ...prior,
    id: 3,
    outside: { able: true },
    forged: { ...prior.forged, files: [{ path: 'src/external.ts' }] },
  });
  const tasks = [prior, declined, outside];
  const strategy = plan(folder, tasks, profile, now).strategy;
  const trusted = guidance(strategy, true);
  expect(trusted).toContain('src/join.ts');
  expect(trusted).toContain('signup');
  expect(trusted).toContain('Respect the owner');
  expect(trusted).not.toMatch(
    /external|client_secret|bad\.ts|node_modules|private title|Extra signup|private trace/,
  );
  expect(guidance(strategy)).not.toContain('src/join.ts');
  expect(assignment(folder, task(4, 'Improve signup'), tasks)).toContain('src/join.ts');
  expect(assignment(folder, task(4, 'Improve exports'), tasks)).not.toContain('src/join.ts');
  expect(
    assignment(folder, task(4, 'Improve signup', { outside: { able: true } }), tasks),
  ).not.toContain('src/join.ts');
  expect(
    assignment(folder, task(4, 'Improve signup'), [{ ...prior, closed: undefined }]),
  ).not.toContain('src/join.ts');
});

it('estimates reach from dependent steps without claiming any customer counts', () => {
  const { strategy, preferred } = plan(
    project(),
    [
      task(1, 'Other'),
      task(2, 'New path', {
        initiative: { title: 'Flow', acceptance: 'Usable', steps: [2, 3, 4] },
      }),
      task(3, 'Docs'),
      task(4, 'Tutorial'),
    ],
    profile,
    now,
  );
  expect(preferred).toEqual([2, 1]);
  expect(strategy.weeks[0]?.tasks[0]?.assessment).toContain('affects 2 other tasks');
  expect(assignment(project(), task(5, 'Guide', { kind: 'content' }))).toContain('rendered page');
  expect(assignment(project(), task(6, 'Signup', { defect: true }))).toContain('fails before');
});
