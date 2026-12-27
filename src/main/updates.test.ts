import type { MessageBoxOptions } from 'electron';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Update } from './download';
import { withScope } from './engine/exec';
import { jobs } from './engine/jobs';
import { updates } from './updates';

const next = { name: 'GritShip-1.2.0-arm64.dmg', version: '1.2.0', size: 12, digest: 'digest' };
const sixHours = 6 * 60 * 60_000;
function setup() {
  const io = {
    current: '1.1.0',
    latest: vi.fn(async (): Promise<Update | null> => next),
    prepare: vi.fn(async () => {}),
    install: vi.fn(async (_update: Update, idle: () => boolean) => {
      expect(jobs.waiting).toBe(true);
      expect(idle()).toBe(true);
    }),
    busy: vi.fn(() => false),
    focused: vi.fn(() => true),
    ask: vi.fn<(options: MessageBoxOptions) => Promise<number>>().mockResolvedValue(0),
    changed: vi.fn(),
  };
  return { ...io, app: updates(io) };
}

afterEach(() => {
  jobs.waiting = false;
  vi.useRealTimers();
});

describe('updating between jobs', () => {
  it('downloads once in the background, then offers the update on focus without stealing it', async () => {
    const { app, latest, prepare, ask, install, focused } = setup();
    focused.mockReturnValue(false);
    await Promise.all([app.check(), app.check()]);
    expect(latest).toHaveBeenCalledExactlyOnceWith('1.1.0');
    expect(prepare).toHaveBeenCalledExactlyOnceWith(next);
    expect(app.menu().label).toContain('1.2.0');
    expect(ask).not.toHaveBeenCalled();
    expect(install).not.toHaveBeenCalled();
    focused.mockReturnValue(true);
    await app.prompt();
    expect(ask).toHaveBeenCalledWith(
      expect.objectContaining({
        buttons: ['Update now', 'Remind me later'],
        cancelId: 1,
      }),
    );
    expect(install).toHaveBeenCalledOnce();
    await app.check(true);
    expect(install).toHaveBeenCalledOnce();
  });

  it('waits for detached work, a failing job, and a release watch across all projects', async () => {
    vi.useFakeTimers();
    const { app, ask, install, busy } = setup();
    let done!: () => void;
    let fail!: (error: Error) => void;
    const first = new Promise<void>((resolve) => {
      done = resolve;
    });
    const second = new Promise<void>((_, reject) => {
      fail = reject;
    });
    const chat = withScope('one', () => first);
    const push = jobs.request('forge:push', () => second);
    const waiting = new Promise<number>(() => {});
    ask.mockResolvedValueOnce(0).mockReturnValueOnce(waiting);
    const check = app.check();
    await vi.advanceTimersByTimeAsync(0);
    expect(ask.mock.calls[0]?.[0]).toMatchObject({
      buttons: ['Update when idle', 'Remind me later'],
      defaultId: 0,
    });
    const start = vi.fn();
    expect(() => jobs.request('agents:run', start)).toThrow('waiting to update');
    expect(() => jobs.request('projects:add', start)).toThrow('waiting to update');
    expect(start).not.toHaveBeenCalled();
    expect(jobs.request('board:known', () => 'reading')).toBe('reading');
    done();
    await chat;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(install).not.toHaveBeenCalled();
    busy.mockReturnValue(true);
    fail(Error('failed'));
    await expect(push).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(install).not.toHaveBeenCalled();
    busy.mockReturnValue(false);
    await vi.advanceTimersByTimeAsync(1000);
    await check;
    expect(ask.mock.calls[1]?.[0].signal?.aborted).toBe(true);
    expect(install).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('closes admission before rechecking a stale Update now choice, and can cancel the wait', async () => {
    vi.useFakeTimers();
    const { app, ask, install, busy } = setup();
    ask.mockImplementationOnce(async () => {
      busy.mockReturnValue(true);
      return 0;
    });
    await app.check();
    expect(ask.mock.calls[0]?.[0].buttons?.[0]).toBe('Update now');
    expect(ask.mock.calls[1]?.[0].buttons).toEqual(['Remind me later']);
    expect(jobs.waiting).toBe(false);
    expect(jobs.request('chat:send', () => 'started')).toBe('started');
    expect(install).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('respects a reminder across focus events, and lets a menu check bring it back sooner', async () => {
    vi.useFakeTimers();
    const { app, ask, install, prepare } = setup();
    ask.mockResolvedValueOnce(1);
    await app.check();
    await app.prompt();
    await app.check();
    expect(ask).toHaveBeenCalledOnce();
    expect(jobs.waiting).toBe(false);
    expect(install).not.toHaveBeenCalled();
    app.menu().click();
    await vi.advanceTimersByTimeAsync(0);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(prepare).toHaveBeenCalledOnce();
    expect(install).toHaveBeenCalledOnce();
  });

  it('rechecks on a timer and stops at quit', async () => {
    vi.useFakeTimers();
    const { app, ask, latest } = setup();
    latest.mockResolvedValueOnce(null);
    ask.mockResolvedValue(1);
    const stop = app.start();
    await vi.advanceTimersByTimeAsync(sixHours);
    expect(ask).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(sixHours);
    expect(ask).toHaveBeenCalledTimes(2);
    stop();
    await vi.advanceTimersByTimeAsync(sixHours);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('does not offer a withdrawn download after a reminder', async () => {
    vi.useFakeTimers();
    const { app, latest, ask, install } = setup();
    ask.mockResolvedValueOnce(1);
    await app.check();
    latest.mockResolvedValue(null);
    await vi.advanceTimersByTimeAsync(sixHours);
    await app.check();
    await app.prompt();
    expect(ask).toHaveBeenCalledOnce();
    expect(install).not.toHaveBeenCalled();
  });

  it('reports no update and download failures on manual checks without interrupting work', async () => {
    const { app, latest, prepare, ask, install } = setup();
    latest.mockResolvedValueOnce(null);
    await app.check(true);
    expect(ask.mock.calls[0]?.[0].message).toContain('up to date');
    prepare.mockRejectedValue(Error('verification'));
    await app.check();
    expect(ask).toHaveBeenCalledOnce();
    await app.check(true);
    expect(ask.mock.calls[1]?.[0].message).toContain('verify');
    expect(installerIdle()).toBe(true);
    expect(install).not.toHaveBeenCalled();
  });

  it('reopens work after a failed install and allows a retry', async () => {
    const { app, install, ask } = setup();
    install.mockRejectedValueOnce(Error('read-only'));
    await app.check(true);
    expect(ask.mock.calls[1]?.[0].message).toContain('could not install');
    expect(installerIdle()).toBe(true);
    await app.check(true);
    expect(install).toHaveBeenCalledTimes(2);
  });
});

const installerIdle = () => !jobs.waiting && !jobs.busy;
