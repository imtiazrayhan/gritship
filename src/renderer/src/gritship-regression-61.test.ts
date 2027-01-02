import { afterEach, expect, it, vi } from 'vitest';
import type { Bridge } from '../../shared/bridge';
import { at, ran, screen } from './agentsFixture';
import { openDesk } from './desk';

afterEach(() => void vi.useRealTimers());

it('refreshes the open profile with the suggestions and evidence saved by Run Radar now', async () => {
  vi.useFakeTimers();
  const { desk, state } = screen();
  const { facts } = state;
  const original = {
    value: '',
    market: '',
    advantage: '',
    alternatives: '',
    stage: 'unknown',
    suggestions: { workflow: 'Choose a time' },
    evidence: 'README',
  };
  const updated = {
    ...original,
    suggestions: { workflow: 'Reserve a table' },
    evidence: 'Booking form',
  };
  let profile = { ...facts.profile!.found!, about: 'Bookings', intelligence: original };
  let board = facts.board!;
  const opened = openDesk(desk.project, {
    projects: { known: async () => ({ profile, reading: false }) },
    board: {
      known: async () => board,
      run: async () => {
        profile = { ...profile, intelligence: updated };
        board = { ...board, last: ran(at('12:00'), 0, 'Reviewed bookings') };
        return board;
      },
    },
    helm: { known: async () => facts.helm },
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
  const stop = opened.listen(() => {});
  await vi.advanceTimersByTimeAsync(0);
  opened.acts.radar();
  await vi.advanceTimersByTimeAsync(0);
  stop();

  expect(opened.now().facts.profile?.found?.intelligence).toEqual(updated);
});
