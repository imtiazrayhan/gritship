// The lifetime of a job includes the gaps between commands, a release watch, and work that
// continues after the page gets its reply. No project file should record an app update.
const active = new Set<Promise<unknown>>();

export const jobs = {
  waiting: false,
  get busy() {
    return active.size > 0;
  },
  track<T>(result: T): T {
    if (result instanceof Promise && !active.has(result)) {
      active.add(result);
      const done = () => active.delete(result);
      void result.then(done, done);
    }
    return result;
  },
  /** An update sheet holds the window. Also guard requests already on their way from the page. */
  request<T>(channel: string, run: () => T): T {
    if (
      this.waiting &&
      !channel.endsWith(':known') &&
      !['projects:list', 'projects:stop', 'chat:answered', 'mail:senders'].includes(channel)
    )
      throw Error('GritShip is waiting to update. Choose “Remind me later” to start new work.');
    return this.track(run());
  },
};
