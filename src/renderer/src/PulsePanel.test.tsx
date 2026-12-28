import { renderToStaticMarkup } from 'react-dom/server';
import { it, expect } from 'vitest';
import { PulsePanel, SearchReading, SearchWork, reading } from './PulsePanel';
const current = {
  start: '2026-12-01',
  end: '2026-12-07',
  clicks: 8,
  impressions: 100,
  position: 3,
  ctr: 0.08,
};
const report = {
  property: 'sc-domain:example.com',
  checked: '2026-12-09T00:00:00Z',
  latest: current.end,
  goal: 10,
  current,
  previous: { ...current, clicks: 10, ctr: 0.1 },
  issue: null,
  stale: false,
};
it('shows setup in Settings and leaves the unconnected Overview alone', () => {
  const setup = renderToStaticMarkup(<PulsePanel name="site" settings />);
  expect(setup).toContain('Choose JSON key');
  expect(setup).toContain('<details class="shut"><summary>Optional');
  expect(renderToStaticMarkup(<PulsePanel name="site" settings expand />)).toContain(
    '<details class="shut" open=""><summary>Optional',
  );
  expect(setup).toContain(
    'By default, Beacon’s AI receives a matching page URL and performance numbers.',
  );
  expect(setup).toContain('Scheduled sending requires a separate opt-in.');
  expect(renderToStaticMarkup(<PulsePanel name="site" />)).toBe('');
});
it('explains the comparison and goal, withholding conclusions for missing or stale data', () => {
  const html = renderToStaticMarkup(<SearchReading report={report} />);
  expect(html).toContain('2 fewer clicks');
  expect(html).toContain('2 to go');
  expect(html).toContain('8.00%');
  expect(reading({ ...report, current: null })).toContain('missing');
  expect(reading({ ...report, stale: true })).toContain('out of date');
  expect(reading({ ...report, issue: 'Unavailable' })).toBe('Unavailable');
  expect(reading({ ...report, latest: null })).toContain('no finalized');
  expect(reading({ ...report, previous: current })).toContain('unchanged');
});

it('shows page and keyword data with a qualified before and after comparison', () => {
  const candidate = {
    key: 'pulse-page',
    page: 'https://example.com/pricing',
    query: 'price plans',
    before: report.previous,
    after: current,
    pageBefore: report.previous,
    pageAfter: current,
    end: current.end,
  };
  const focus = {
    failed: false,
    candidate: null,
    observation: {
      event: '2026-11-30',
      task: 7,
      added: '2026-11-28T12:00:00Z',
      kind: 'merge' as const,
      result: candidate,
    },
  };
  const html = renderToStaticMarkup(
    <SearchWork name="site" tasks={[]} report={{ ...report, focus }} />,
  );
  const growing = renderToStaticMarkup(
    <SearchWork
      name="site"
      tasks={[]}
      report={{
        ...report,
        focus: {
          ...focus,
          candidate: {
            ...candidate,
            key: 'pulse-test-expand',
            before: current,
            after: report.previous,
          },
          history: [focus.observation, { ...focus.observation, task: 6 }],
        },
      }}
    />,
  );
  expect(growing).toContain('Expand an existing answer');
  expect(growing).toContain('Earlier search results (1)');
  expect(growing).toContain('Task 6');
  expect(html).toContain('price plans');
  expect(html).toContain('https://example.com/pricing');
  expect(html).toContain('10 clicks');
  expect(html).toContain('8 clicks');
  expect(html).toContain('cannot establish cause');
});
