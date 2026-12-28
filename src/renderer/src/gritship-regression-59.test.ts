import { afterEach, expect, it, vi } from 'vitest';
import type { Bridge } from '../../shared/bridge';
import { screen } from './agentsFixture';
import { LOOK, openDesk } from './desk';

afterEach(() => void vi.useRealTimers());

it('finds a first profile saved between looks after the reading failed', async () => {
  vi.useFakeTimers();
  const { desk, state } = screen();
  const { facts } = state;
  const found = facts.profile?.found;
  const known = vi.fn<Bridge['projects']['known']>().mockResolvedValueOnce({
    profile: null,
    reading: false,
    starts: true,
    failed: { why: 'later', detail: 'out of quota' },
  });
  const open = openDesk(desk.project, {
    projects: { known, read: vi.fn() },
    board: { known: async () => facts.board },
    helm: { known: async () => ({ ...facts.helm, autonomy: { mode: 'full' } }) },
    forge: { known: async () => facts.forge },
    beacon: { known: async () => facts.beacon },
    signal: { known: async () => facts.signal },
    agents: { known: async () => facts.agents },
    activity: { known: async () => facts.log },
    chat: { known: async () => facts.chats },
    release: { known: async () => facts.release },
    services: { known: async () => facts.services },
    mail: { known: async () => [] },
  } as unknown as Omit<Bridge, 'ai'>);
  const stop = open.listen(() => {});
  await vi.advanceTimersByTimeAsync(0);

  known.mockResolvedValue({ profile: found ?? null, reading: false });
  await vi.advanceTimersByTimeAsync(LOOK);
  stop();
  expect(open.now().facts.profile).toEqual({ found });
});
