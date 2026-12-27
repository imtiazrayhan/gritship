import { describe, expect, it } from 'vitest';
import type { AiState } from '../shared/ai';
import { modelsFor } from './engine/connect';
import { remember } from './remember';

/** An answer of the tools: Claude Code in this version, ready for jobs or not. */
const said = (version: string, ready = true): AiState => ({
  claude: { version, current: true, signedIn: ready, plan: null, said: null, ready },
  agy: { version: null, signedIn: null, said: null, limits: null, limitsWhy: null, ready: false },
  models: modelsFor(ready, false),
});

/** Tools that answer when the test says so, in the order that it chooses. */
function tools() {
  const open: { resolve: (now: AiState) => void; reject: (why: Error) => void }[] = [];
  const memory = remember(
    () => new Promise((resolve, reject) => void open.push({ resolve, reject })),
  );
  return { ...memory, open };
}

describe('remember', () => {
  it('knows nothing before the first answer, and then what the tools said', async () => {
    const { known, state, open } = tools();
    expect(known()).toBeNull();

    const first = state();
    expect(known()).toBeNull();

    open[0]!.resolve(said('1.0.0'));
    expect(await first).toEqual(said('1.0.0'));
    expect(known()).toEqual(said('1.0.0'));
  });

  it('asks the tools anew each time, also when it knows an answer', async () => {
    const { known, state, open } = tools();
    const first = state();
    open[0]!.resolve(said('1.0.0'));
    await first;

    const second = state();
    expect(open).toHaveLength(2);
    // The next window can go on with this one until the tools have answered.
    expect(known()).toEqual(said('1.0.0'));

    open[1]!.resolve(said('2.0.0'));
    expect(await second).toEqual(said('2.0.0'));
    expect(known()).toEqual(said('2.0.0'));
  });

  it('knows nothing again after an answer that no tool is ready', async () => {
    const { known, state, open } = tools();
    const first = state();
    open[0]!.resolve(said('1.0.0'));
    await first;

    const second = state();
    open[1]!.resolve(said('1.0.0', false));
    // The page that asked still gets the answer.
    expect(await second).toEqual(said('1.0.0', false));
    expect(known()).toBeNull();
  });

  it('keeps the fresh answer when an old one comes late', async () => {
    const { known, state, open } = tools();
    const old = state();
    const fresh = state();

    open[1]!.resolve(said('2.0.0'));
    await fresh;
    open[0]!.resolve(said('1.0.0'));
    await old;
    expect(known()).toEqual(said('2.0.0'));
  });

  it('does not bring a tool back with an old answer that comes late', async () => {
    const { known, state, open } = tools();
    const old = state();
    const fresh = state();

    open[1]!.resolve(said('1.0.0', false));
    await fresh;
    open[0]!.resolve(said('1.0.0'));
    await old;
    expect(known()).toBeNull();
  });

  it('keeps what it knows when the tools could not be asked', async () => {
    const { known, state, open } = tools();
    const first = state();
    open[0]!.resolve(said('1.0.0'));
    await first;

    const second = state();
    open[1]!.reject(new Error('no such folder'));
    await expect(second).rejects.toThrow('no such folder');
    expect(known()).toEqual(said('1.0.0'));
  });
});
