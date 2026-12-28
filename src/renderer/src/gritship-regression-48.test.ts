import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { PullsView } from './PullsScreen';

it('does not promise a two-correction limit for a fully autonomous project', () => {
  const props = {
    name: 'demo',
    report: {
      mode: 'autonomous' as const,
      requirePull: true,
      github: true,
      at: null,
      busy: null,
      error: null,
      pulls: [],
      history: [],
    },
    helm: true,
    autonomy: 'full' as const,
    deploy: true,
    send: vi.fn(),
    stop: vi.fn(),
  };
  const html = renderToStaticMarkup(createElement(PullsView, props));
  expect(html).not.toContain('up to two branch updates or fixes');
});
