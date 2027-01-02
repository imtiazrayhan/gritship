import { afterEach, expect, it, vi } from 'vitest';
import type { AiState } from '../../shared/ai';
import { App } from './App';
import * as page from './pressFixture';

const effects = vi.hoisted((): (() => unknown)[] => []);
vi.mock('react', async (real) => {
  const held = (await import('./pressFixture')).holding(await real());
  return {
    ...held,
    useRef: (current: unknown) => held.useState({ current })[0],
    useEffect: (effect: () => unknown) => void effects.push(effect),
    useSyncExternalStore: (_subscribe: unknown, read: () => unknown) => read(),
  };
});
vi.mock('react/jsx-dev-runtime', async (real) =>
  (await import('./pressFixture')).keeping(await real()),
);
afterEach(() => vi.unstubAllGlobals());

it('keeps Codex setup and a running agy test through background refreshes', async () => {
  const missing = { version: null, signedIn: null, said: null, ready: false };
  const codex = {
    ...missing,
    version: '0.180.0',
    signedIn: true,
    current: true,
    node: true,
    enabled: false,
  };
  const none: AiState = {
    claude: { ...missing, current: false, plan: null },
    agy: { ...missing, version: '1.9.0', signedIn: true, limits: null, limitsWhy: null },
    codex,
    models: null,
  };
  const ready: AiState = {
    ...none,
    codex: { ...codex, enabled: true, ready: true },
    models: { board: ['codex'], coder: ['codex'], reviewer: ['codex'] },
  };
  let finish!: (answer: AiState) => void;
  const background = new Promise<AiState>((resolve) => {
    finish = resolve;
  });
  let finishTest!: (answer: AiState) => void;
  const testing = new Promise<AiState>((resolve) => {
    finishTest = resolve;
  });
  let enabled = false;
  const state = vi
    .fn(async () => (enabled ? ready : none))
    .mockResolvedValueOnce(none)
    .mockReturnValueOnce(background);
  const location = { hash: '#/tools' };
  vi.stubGlobal('window', {
    location,
    addEventListener: vi.fn(),
    gritship: {
      ai: {
        known: async () => null,
        state,
        testAgy: () => testing,
        codex: async (on: boolean) => {
          enabled = on;
        },
        missing: async () => [],
      },
      usage: { known: async () => null },
      projects: { list: async () => [] },
    },
  });

  page.reset();
  page.drawn(<App />);
  effects.splice(0).forEach((effect) => effect());
  await Promise.resolve();

  // The first effect runs only on mount. Opening AI tools now starts the background check.
  page.drawn(<App />);
  effects.slice(1).forEach((effect) => effect());
  await page.press('Use Codex');
  const connected = page.drawn(<App />);
  finish(none);
  await background;
  const tools = page.drawn(<App />);
  const link = /href="([^"]+)">Continue to add a project<\/a>/.exec(tools)?.[1];

  state.mockRejectedValueOnce(new Error('No answer.'));
  await page.press('Check again');
  const failed = page.drawn(<App />);

  // Visit Projects and return to AI tools before the agy test finishes.
  await page.does(
    page.part('input', (p) => p.name === 'setup-tool' && p.value === 'agy'),
    'onChange',
  );
  page.drawn(<App />);
  await page.press('Run the test');
  location.hash = link ?? '#/tools';
  const opened = page.drawn(<App />);
  location.hash = '#/tools';
  effects.length = 0;
  page.drawn(<App />);
  effects.slice(1).forEach((effect) => effect());
  await Promise.resolve();
  const pending = page.drawn(<App />);
  finishTest({ ...ready, agy: { ...ready.agy, limits: true, ready: true } });
  await testing;

  expect({
    connected: connected.includes('Turn off Codex'),
    enabled: tools.includes('Turn off Codex'),
    link,
    error: failed.includes('The tools could not be checked: No answer.'),
    opened: opened.includes('Add a project'),
    pending: /disabled[^>]*>Testing\./.test(pending),
    passed: page.drawn(<App />).includes('>Passed</dd>'),
  }).toEqual({
    connected: true,
    enabled: true,
    link: '#/projects',
    error: true,
    opened: true,
    pending: true,
    passed: true,
  });
});
