import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { BrowserChecks, Run, Visit } from '../../shared/journey';
import { BrowserChecksPanel, BrowserChecksView, watchChecks } from './BrowserChecksPanel';
import { LOOK } from './desk';

const desktop = { blank: false, overflow: false, unnamed: 2, unreachable: 3, fields: 4, forms: 1 };
const home: Visit = {
  ok: true,
  desktop,
  mobile: { ...desktop, blank: true, overflow: true, unnamed: 5 },
};
const latest: Run = {
  at: '2026-12-10T12:00:00Z',
  afterRelease: 42,
  result: { home, next: { route: 'docs', visit: home } },
};
const ready: BrowserChecks = { available: true, enabled: true, busy: false };
function draw(change: Partial<BrowserChecks> = {}, compact = false, pending?: boolean | 'run') {
  return renderToStaticMarkup(
    <BrowserChecksView
      name="thing"
      compact={compact}
      report={{ ...ready, ...change }}
      pending={pending}
      act={vi.fn()}
    />,
  );
}

it('waits for a live site and shows read errors without offering actions', () => {
  expect(renderToStaticMarkup(<BrowserChecksPanel name="thing" />)).toBe('');
  expect(draw({ available: false, latest })).toBe('');
  const error = draw({ available: false, error: 'Read failed' });
  expect(error).toContain('Read failed');
  expect(error).not.toContain('<button');
});

it('offers a manual check and locks both controls during a check or setting change', () => {
  expect(draw()).toContain('Run without AI');
  expect(draw()).toContain('aria-checked="true"');
  expect(draw()).toContain('never signs in or submits forms');
  expect(draw({ enabled: false })).toContain('aria-checked="false"');
  expect(draw({ enabled: false }).match(/disabled/g)).toHaveLength(1);
  for (const html of [draw({ busy: true }), draw({}, false, false), draw({}, false, 'run')]) {
    expect(html.match(/disabled/g)).toHaveLength(2);
    expect(html).toContain('role="status"');
  }
});

it('keeps Overview read-only and links to Radar only with an enabled result', () => {
  expect(draw({}, true)).toBe('');
  expect(draw({ latest, enabled: false }, true)).toBe('');
  expect(draw({ latest, available: false }, true)).toBe('');
  const html = draw({ latest }, true);
  expect(html).toContain('#/p/thing/agents/radar');
  expect(html).toContain('Review layout or controls');
  expect(html).not.toContain('<button');
});

it('labels each viewport and compares only matching paths, including prior failures', () => {
  const previous: Run = {
    at: '2026-12-09T12:00:00Z',
    result: {
      home: { ok: false, why: 'timeout' },
      next: { route: 'docs', visit: { ok: false, why: 'status', status: 503 } },
    },
  };
  const html = draw({ latest, previous });
  for (const words of [
    'After release #42',
    'Desktop',
    'Narrow (390px)',
    '2 unnamed',
    '5 unnamed',
    '3 outside tab order',
    '4 fields',
    '1 form',
    'Looks blank',
    'Horizontal overflow',
    'keyboard tab order',
    'Incomplete · timed out',
    'HTTP 503',
    '/docs',
  ])
    expect(html).toContain(words);
  const changed = draw({
    latest: { ...latest, result: { home, next: { route: 'pricing', visit: home } } },
    previous,
  });
  expect(changed).toContain('No previous result for this path');
  expect(changed).not.toContain('503');
  expect(changed).toContain('timed out');
});

it('keeps missing links and failed visits incomplete in both views', () => {
  for (const compact of [true, false]) {
    expect(draw({ latest: { ...latest, result: { home } } }, compact)).toContain(
      'Incomplete · No eligible next link',
    );
    for (const why of ['network', 'blocked', 'timeout', 'unavailable'] as const) {
      const html = draw({ latest: { ...latest, result: { home: { ok: false, why } } } }, compact);
      expect(html).toContain('Incomplete');
      expect(html).not.toContain('No eligible next link');
    }
  }
});

it('ignores stale polls and duplicate actions, resumes refresh and stops on close', async () => {
  vi.useFakeTimers();
  const api = {
    known: vi.fn(async () => ready),
    run: vi.fn(async () => ({ ...ready, latest })),
    turn: vi.fn(async (_name: string, enabled: boolean) => ({ ...ready, enabled })),
  };
  const show = vi.fn();
  const watcher = watchChecks('thing', api, show);
  try {
    await vi.advanceTimersByTimeAsync(0);
    let finish!: (value: BrowserChecks) => void;
    api.known.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    await vi.advanceTimersByTimeAsync(LOOK);
    const running = watcher.refresh('run');
    await watcher.refresh(false);
    await running;
    expect(api.turn).not.toHaveBeenCalled();
    expect(api.run).toHaveBeenCalledWith('thing');
    finish(ready);
    await vi.advanceTimersByTimeAsync(0);
    expect(show).toHaveBeenLastCalledWith({ ...ready, latest });
    await watcher.refresh(false);
    expect(api.turn).toHaveBeenCalledWith('thing', false);
    expect(show).toHaveBeenLastCalledWith({ ...ready, enabled: false });
    api.known.mockRejectedValueOnce(new Error());
    await vi.advanceTimersByTimeAsync(LOOK);
    expect(show).toHaveBeenLastCalledWith(
      expect.objectContaining({ error: expect.stringContaining('Retrying') }),
    );
    watcher.close();
    await vi.advanceTimersByTimeAsync(LOOK);
    expect(api.known).toHaveBeenCalledTimes(3);
  } finally {
    watcher.close();
    vi.useRealTimers();
  }
});
