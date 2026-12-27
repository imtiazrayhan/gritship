import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Preview } from '../../shared/forge';
import { AGAIN, SOON, watchPreview } from './previewing';

const pushed = '2026-12-25T09:45:00.000Z';
beforeEach(() => vi.useFakeTimers({ now: Date.parse(pushed) }));
afterEach(() => vi.useRealTimers());

/** Watches with these answers, one for each question, and the last one for all that follow. */
function watching(...answers: Preview[]) {
  const seen: Preview[] = [];
  const ask = vi.fn(async () => (answers.length > 1 ? answers.shift() : answers[0]) ?? null);
  const stop = watchPreview(ask, pushed, (now) => seen.push(now));
  return { ask, seen, stop };
}

describe('watchPreview', () => {
  it('asks at once, and again until the preview is there', async () => {
    const { ask, seen } = watching(null, 'building', 'building', 'ready');

    await vi.advanceTimersByTimeAsync(0);
    expect(seen).toEqual([null]);
    await vi.advanceTimersByTimeAsync(3 * AGAIN);
    expect(seen).toEqual([null, 'building', 'building', 'ready']);
    await vi.advanceTimersByTimeAsync(10 * AGAIN);
    expect(ask).toHaveBeenCalledTimes(4);
  });

  it('gives up on a host that makes no previews', async () => {
    const { ask } = watching(null);

    await vi.advanceTimersByTimeAsync(SOON);
    const asked = ask.mock.calls.length;
    expect(asked).toBeGreaterThan(1);
    await vi.advanceTimersByTimeAsync(SOON);
    expect(ask).toHaveBeenCalledTimes(asked);
  });

  it('asks once for a change that was pushed long ago', async () => {
    vi.setSystemTime(Date.parse(pushed) + SOON);
    const { ask } = watching(null);

    await vi.advanceTimersByTimeAsync(10 * AGAIN);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('asks and shows nothing more after its end', async () => {
    const { ask, seen, stop } = watching('building');
    stop();
    await vi.advanceTimersByTimeAsync(5 * AGAIN);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([]);

    const later = watching('building');
    await vi.advanceTimersByTimeAsync(0);
    later.stop();
    await vi.advanceTimersByTimeAsync(5 * AGAIN);
    expect(later.ask).toHaveBeenCalledTimes(1);
    expect(later.seen).toEqual(['building']);
  });
});
