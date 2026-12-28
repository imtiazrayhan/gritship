import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { Sentinel } from '../../shared/sentinel';
import { PullsView } from './PullsScreen';

it('does not report a merge pause under full autonomy when PRs are optional', () => {
  const report: Sentinel = {
    mode: 'autonomous',
    requirePull: false,
    github: true,
    busy: null,
    at: null,
    error: null,
    pulls: [],
    history: [],
  };
  const props = {
    name: 'demo',
    report,
    helm: true,
    deploy: true,
    autonomy: { mode: 'full' as const },
    send: vi.fn(),
    stop: vi.fn(),
  };
  const html = renderToStaticMarkup(createElement(PullsView, props));
  expect(html).not.toContain('Automatic merging is paused.');
});
