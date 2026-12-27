import fs from 'node:fs';
import path from 'node:path';
import type { Config, Data, Outcomes } from '../../shared/outcomes';
import { isRecord } from './ask';
import { known as boardOf } from './board';
import { guard, manage } from './automation';
import { managedFlag } from './managedFlag';
import { analyze } from './impact';
import type { Vault } from './mail';
import {
  configOf,
  dataOf,
  experimentOf,
  goalOf,
  isSource,
  loadOutcomes,
  metrics,
  saveOutcomes,
  stale,
  values,
  type Connection,
  type State,
} from './outcomeState';
import { posthog } from './posthog';
import { find } from './profile';
import { projectsRoot } from './project';
import { sentry } from './sentry';
import { stripe } from './stripe';

function measure(config: Config, token: string, now: Date): Promise<Data> {
  switch (config.source) {
    case 'stripe':
      return stripe(config, token, now);
    case 'posthog':
      return posthog(config, token, now);
    case 'sentry':
      return sentry(config, token, now);
  }
}

const empty = (error: string): Outcomes => ({ error, readings: [], goal: null, findings: [] });
const hours = (entry: Connection) =>
  entry.failed || !!entry.manager || entry.config.source === 'sentry' ? 1 : 24;
const invalid = 'Check the project and the saved product connections.';
const copying = (folder: string) => fs.statSync(folder, { bigint: true }).ino;

// Connect, refresh and remove share one writer per project. Keep a credential bound to
// its original endpoint and project, even if somebody changes a saved config.
export function outcomes(
  vault: Vault,
  root = projectsRoot,
  now = () => new Date(),
  read = measure,
  flag = managedFlag,
) {
  const busy = new Set<string>();
  function folderOf(name: unknown) {
    const project = find(name, root);
    if (!project) throw new Error();
    return path.join(root, project.name);
  }
  function known(name: unknown): Outcomes {
    try {
      const state = loadOutcomes(folderOf(name));
      return analyze(state, state.connections.length ? boardOf(name, root).tasks : [], now());
    } catch {
      return empty(invalid);
    }
  }
  async function update(
    name: unknown,
    job: (state: State, at: Date) => Promise<string | null>,
  ): Promise<Outcomes> {
    let folder: string;
    try {
      folder = folderOf(name);
    } catch {
      return empty(invalid);
    }
    if (busy.has(folder))
      return {
        ...known(name),
        error: 'Product metrics are updating. Try again when the refresh finishes.',
      };
    busy.add(folder);
    try {
      const id = copying(folder);
      const state = loadOutcomes(folder);
      const error = await job(state, now());
      if (id !== copying(folder)) return empty('The project changed while reading metrics.');
      saveOutcomes(folder, state);
      return { ...known(name), error };
    } catch {
      return {
        ...known(name),
        error: 'Could not update these settings. Check the supplied values and Mac keychain.',
      };
    } finally {
      busy.delete(folder);
    }
  }
  function connect(name: unknown, input: unknown, secret: unknown) {
    return update(name, async (state, at) => {
      if (typeof secret !== 'string' || !/^[!-~]{1,4096}$/.test(secret))
        return 'Enter a valid read-only credential.';
      const config = configOf(input);
      if (config.source === 'posthog' && config.experiment)
        return 'Connect PostHog before setting up a comparison.';
      if (state.connections.some((c) => c.config.source === config.source))
        return 'Disconnect the existing service before replacing it.';
      const sealed = await vault.seal(JSON.stringify({ name, config, secret }));
      if (!sealed) return 'Allow access to your Mac keychain.';
      try {
        const data = dataOf(await read(config, secret, at), config.source);
        const checked = at.toISOString();
        state.connections.push({
          config,
          sealed: sealed.toString('base64'),
          data,
          checked,
          attempted: checked,
          failed: false,
          history: [{ at: checked, values: values(data) }],
        });
        if (
          config.source === 'sentry' &&
          state.connections.some((x) => x.manager?.phase === 'running') &&
          guard(state.connections.at(-1), at)
        )
          return advance(name, state, at);
        return null;
      } catch {
        return 'Could not verify this connection. Check the key, permissions, region and project. Incomplete or unsupported data is rejected.';
      }
    });
  }
  async function refreshOne(name: unknown, c: Connection, at: Date) {
    const { config } = c;
    c.attempted = at.toISOString();
    try {
      const clear: unknown = JSON.parse(await vault.unseal(Buffer.from(c.sealed, 'base64')));
      const base = config.source === 'posthog' ? { ...config, experiment: undefined } : config;
      if (
        !isRecord(clear) ||
        clear.name !== name ||
        typeof clear.secret !== 'string' ||
        JSON.stringify(clear.config) !== JSON.stringify(base)
      )
        throw new Error();
      const data = dataOf(await read(config, clear.secret, at), config.source);
      c.data = data;
      c.checked = c.attempted;
      c.failed = false;
      const date = c.checked.slice(0, 10);
      // Preserve the opening baseline when a manual refresh follows a merge in the same bucket.
      const bucket = config.source === 'sentry' ? c.checked.slice(0, 13) : date;
      const opening = c.history.find((row) => row.at.startsWith(bucket));
      c.history = [
        ...c.history.filter(
          (row) => !row.at.startsWith(bucket) || (row === opening && row.at !== c.checked),
        ),
        { at: c.checked, values: values(data) },
      ].slice(-100);
      return null;
    } catch {
      c.failed = true;
      return 'Refresh failed. Check the connection and permissions. The previous reading is preserved.';
    }
  }
  async function advance(
    name: unknown,
    state: State,
    at: Date,
    input?: string | null,
    growth = false,
  ) {
    const c = state.connections.find((x) => x.config.source === 'posthog');
    if (!c || (!c.manager && input === undefined))
      return input === undefined ? null : 'Connect PostHog first.';
    const project = find(name, root);
    if (!project?.repo) return 'Connect a repository to run experiments.';
    const folder = folderOf(name);
    const id = copying(folder);
    return manage(
      c,
      {
        name: project.name,
        repo: project.repo,
        at,
        vault,
        flag,
        goal: state.goal,
        growth,
        tasks: boardOf(name, root).tasks,
        unsafe: guard(
          state.connections.find((x) => x.config.source === 'sentry'),
          at,
        ),
        checkpoint: () => {
          if (id !== copying(folder)) throw new Error();
          saveOutcomes(folder, state);
        },
      },
      input,
    );
  }
  const automation = (name: unknown, input: unknown, scope?: unknown) =>
    update(name, async (state, at) => {
      if (input !== null && typeof input !== 'string') return 'Enter a management key.';
      if (scope !== undefined && scope !== 'growth') return 'Unknown experiment scope.';
      return advance(name, state, at, input, scope === 'growth');
    });
  const refresh = (name: unknown, source: unknown) =>
    update(name, async (state, at) => {
      const c = state.connections.find((c) => c.config.source === source);
      if (!c) return 'Connect the service first.';
      const error = await refreshOne(name, c, at);
      if (
        source === 'posthog' ||
        (source === 'sentry' &&
          guard(c, at) &&
          state.connections.some((x) => x.manager?.phase === 'running'))
      ) {
        const problem = await advance(name, state, at);
        return problem ?? error;
      }
      return error;
    });
  const disconnect = (name: unknown, source: unknown) =>
    update(name, async (state) => {
      if (source === 'posthog' && state.connections.some((x) => x.manager))
        return 'Stop automation before disconnecting PostHog.';
      if (!isSource(source)) return 'Unknown connection.';
      state.connections = state.connections.filter((c) => c.config.source !== source);
      if (state.goal && metrics[state.goal.metric] === source) state.goal = null;
      return null;
    });
  const goal = (name: unknown, input: unknown) =>
    update(name, async (state, at) => {
      if (input === null) {
        state.goal = null;
        return null;
      }
      if (!isRecord(input)) return 'Choose a goal.';
      const next = goalOf({ ...input, baseline: 0, at: at.toISOString() });
      if (next.deadline < at.toISOString().slice(0, 10)) return 'Choose today or a later date.';
      const reading = state.connections.find((c) => c.config.source === metrics[next.metric]);
      const baseline = reading && values(reading.data)[next.metric];
      if (!reading || reading.failed || stale(reading, at) || baseline === undefined)
        return 'A fresh reading with a measurable baseline is required.';
      state.goal = { ...next, baseline };
      return null;
    });
  const experiment = (name: unknown, input: unknown) =>
    update(name, async (state, at) => {
      const c = state.connections.find((c) => c.config.source === 'posthog');
      if (c?.manager) return 'Stop automation before managing a manual comparison.';
      if (c?.config.source !== 'posthog' || c.data.source !== 'posthog')
        return 'Connect PostHog first.';
      if (input === null) {
        delete c.config.experiment;
        delete c.data.experiment;
        return null;
      }
      if (c.config.experiment) return 'Clear the existing comparison before registering another.';
      const plan = experimentOf(input);
      if (plan.startedAt !== undefined)
        return 'Automatic launch times are reserved for managed tests.';
      if (plan.start < at.toISOString().slice(0, 10))
        return 'Choose a start date of today or later in UTC.';
      c.config.experiment = plan;
      const error = await refreshOne(name, c, at);
      if (error) delete c.config.experiment;
      return error;
    });
  async function scheduled(name: unknown) {
    const due = (c: Connection, at: Date) =>
      at.getTime() - Date.parse(c.attempted) >= hours(c) * 3600000;
    try {
      if (!loadOutcomes(folderOf(name)).connections.some((c) => due(c, now()))) return;
      await update(name, async (state, at) => {
        const batch = state.connections.filter((c) => due(c, at));
        await Promise.all(batch.map((c) => refreshOne(name, c, at)));
        if (
          batch.some((c) => c.manager) ||
          (state.connections.some((c) => c.manager?.phase === 'running') &&
            guard(
              state.connections.find((c) => c.config.source === 'sentry'),
              at,
            ))
        )
          return advance(name, state, at);
        return null;
      });
    } catch {
      /* An unreadable file must not stop the other agents. Settings reports the problem. */
    }
  }
  return { automation, known, connect, refresh, disconnect, goal, experiment, scheduled };
}
