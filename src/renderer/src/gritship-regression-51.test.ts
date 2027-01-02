import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AiState } from '../../shared/ai';
import * as page from './pressFixture';
import { ProjectsScreen } from './ProjectsScreen';

vi.mock('react', async (real) => (await import('./pressFixture')).holding(await real()));
vi.mock('react/jsx-dev-runtime', async (real) =>
  (await import('./pressFixture')).keeping(await real()),
);
beforeEach(page.reset);
afterEach(() => vi.unstubAllGlobals());

it('waits for confirmation before adding a repo whose live URL loses its query', async () => {
  const add = vi.fn(async () => ({ ok: true, project: { name: 'thing' } }));
  vi.stubGlobal('window', { gritship: { projects: { add } } });
  const screen = createElement(ProjectsScreen, {
    ai: { claude: { ready: true } } as AiState,
    projects: [],
    said: null,
    load: async () => {},
  });

  page.drawn(screen);
  await page.does(
    page.part('input', (p) => p.id === 'link'),
    'onChange',
    'github.com/o/thing',
  );
  page.drawn(screen);
  await page.does(
    page.part('input', (p) => p.id === 'goal'),
    'onChange',
    'Complete checkout',
  );
  page.drawn(screen);
  await page.does(
    page.part('input', (p) => p.id === 'add-live-url'),
    'onChange',
    'https://example.com/shop?x=1',
  );
  page.drawn(screen);
  await page.does(page.part('form'), 'onSubmit');
  expect(add).not.toHaveBeenCalled();
});
