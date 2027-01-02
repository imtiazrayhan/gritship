import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import type { Bridge } from '../../shared/bridge';
import type { Release } from '../../shared/release';
import { screen } from './agentsFixture';
import { openDesk } from './desk';
import { ForgeScreen } from './ForgeScreen';
import * as page from './pressFixture';

vi.mock('react/jsx-dev-runtime', async (real) =>
  (await import('./pressFixture')).keeping(await real()),
);
afterEach(() => vi.unstubAllGlobals());

it('keeps unsaved release checks when Forge activates a new live page', async () => {
  // Let React decide which components stay mounted. Stand in for the DOM and desktop bridge.
  vi.stubGlobal('document', {
    nodeType: 9,
    addEventListener() {},
    removeEventListener() {},
    createTextNode: (text: string) => ({ nodeType: 3, nodeValue: text }),
    createElement: (tag: string) => ({
      nodeType: 1,
      tagName: tag.toUpperCase(),
      nodeName: tag.toUpperCase(),
      ownerDocument: document,
      style: {},
      addEventListener() {},
      setAttribute() {},
      removeAttribute() {},
      appendChild() {},
      insertBefore() {},
      removeChild() {},
    }),
  });

  const fixture = screen({ helm: null });
  const { facts } = fixture.state;
  let stored: Release = { on: false, url: null };
  const release: Pick<Bridge['release'], 'known' | 'turn' | 'script'> = {
    known: async () => ({ ...stored }),
    async turn(_name, on, url) {
      stored = { ...stored, on, url: new URL(url).href };
      return { ok: true, release: { ...stored } };
    },
    async script(_name, script, workflow) {
      stored = { ...stored, script, workflow };
      return { ok: true, release: { ...stored } };
    },
  };
  const save = vi.spyOn(release, 'script');
  const gritship = {
    release,
    projects: { known: async () => ({ profile: facts.profile?.found, reading: false }) },
    board: { known: async () => facts.board },
    helm: { known: async () => facts.helm },
    forge: { known: async () => facts.forge },
    beacon: { known: async () => facts.beacon },
    signal: { known: async () => facts.signal },
    agents: { known: async () => facts.agents },
    activity: { known: async () => facts.log },
    chat: { known: async () => facts.chats },
    services: { known: async () => facts.services },
    mail: { known: async () => [] },
  };
  class HTMLIFrameElement {}
  vi.stubGlobal('window', { document, HTMLIFrameElement, gritship });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

  const root = createRoot(document.createElement('div'));
  let desk = openDesk(fixture.desk.project, window.gritship);
  let stop = desk.listen(() => {});
  const draw = () => {
    page.drawn(null); // Clear the captured controls before each client render.
    const props = { desk, state: desk.now(), ai: fixture.ai };
    return act(() => root.render(createElement(ForgeScreen, props)));
  };
  const checks = () => ({
    script: page.part('input', ({ id }) => id === 'proof').value,
    workflow: page.part('textarea').value,
    disabled: page.part('button', ({ children }) => children === 'Save').disabled,
  });
  const script = 'test:live';
  const workflow = 'open /docs\nexpect #done';
  try {
    await Promise.resolve(); // Let the initial release.known answer reach the desk.
    await draw();
    const proof = page.part('input', ({ id }) => id === 'proof');
    await act(() => page.does(proof, 'onChange', script));
    await act(() => page.does(page.part('textarea'), 'onChange', workflow));
    const live = page.part('input', ({ id }) => id === 'live');
    await act(() => page.does(live, 'onChange', 'https://thing.example'));
    await draw();
    const activating = page.does(page.part('form'), 'onSubmit');
    await draw();
    await activating;
    await draw();
    // The fixture also captured the address form React discarded while syncing the URL.
    // Capture only the settled controls so the second form is the one with Save.
    await draw();

    const drafts = checks();
    const toggle = page.part('button', ({ role }) => role === 'switch');
    const activated = {
      on: toggle['aria-checked'],
      url: page.part('input', ({ id }) => id === 'live').value,
      saves: save.mock.calls.length,
    };
    const addressForm = page.part('form');
    const checksForm = page.part('form', (form) => form !== addressForm);
    await page.does(checksForm, 'onSubmit');
    await act(() => root.render(null));
    stop();
    desk = openDesk(fixture.desk.project, window.gritship);
    stop = desk.listen(() => {});
    await Promise.resolve();
    await draw();

    expect({ activated, drafts, saves: save.mock.calls, reopened: checks() }).toEqual({
      activated: { on: true, url: 'https://thing.example/', saves: 0 },
      drafts: { script, workflow, disabled: false },
      saves: [[fixture.desk.project.name, script, workflow]],
      reopened: { script, workflow, disabled: true },
    });
  } finally {
    stop();
    await act(() => root.unmount());
  }
});
