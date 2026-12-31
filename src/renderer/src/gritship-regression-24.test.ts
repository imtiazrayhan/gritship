import { createElement } from 'react';
import { expect, it, vi } from 'vitest';
import * as page from './pressFixture';
import { ProjectsScreen } from './ProjectsScreen';

vi.mock('react', async (real) => (await import('./pressFixture')).holding(await real()));
vi.mock('react/jsx-dev-runtime', async (real) =>
  (await import('./pressFixture')).keeping(await real()),
);

it('offers website automation without a repository live URL or release guidance', async () => {
  page.reset();
  const tool = { version: '9.9.9', signedIn: true, said: null, ready: true };
  const screen = createElement(ProjectsScreen, {
    ai: {
      claude: { ...tool, current: true, plan: null },
      agy: { ...tool, version: null, signedIn: false, ready: false, limits: null, limitsWhy: null },
      models: { board: ['a-model'], coder: ['a-model'], reviewer: ['a-model'] },
    },
    projects: [],
    said: null,
    load: async () => {},
  });
  page.drawn(screen);
  await page.does(
    page.part('input', (p) => p.id === 'link'),
    'onChange',
    'example.com',
  );
  const initial = page.drawn(screen);
  // A website with no automation selector should fail the assertion below, not the lookup.
  if (initial.includes('Choose by area')) {
    await page.does(page.part('select'), 'onChange', 'custom');
  }
  const custom = page.drawn(screen);
  if (initial.includes('Fully autonomous')) {
    await page.does(page.part('select'), 'onChange', 'full');
  }
  const full = page.drawn(screen);
  const website = initial + custom + full;
  expect({
    modes: initial.match(/Standard autopilot|Fully autonomous|Choose by area/g),
    areas: [...custom.matchAll(/<input\b[^>]*\bname="([^"]+)"/g)].map((match) => match[1]),
    social: full.includes('Social posts are saved in Drafts'),
    outreach: full.includes('Send new outreach from'),
    liveUrl: website.includes('id="add-live-url"'),
    releases: /auto-deploy|main branch|pull requests|reach main|id="delivery"/.test(website),
    repoWork: full.includes('automatic retries'),
  }).toEqual({
    modes: ['Standard autopilot', 'Fully autonomous', 'Choose by area'],
    areas: ['social', 'outreach'],
    social: true,
    outreach: true,
    liveUrl: false,
    releases: false,
    repoWork: false,
  });
});
