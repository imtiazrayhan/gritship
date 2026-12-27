// The files that version 0.2.0 kept of a project, read by the app as it is now. Many files count as
// unreadable as a whole when one thing in them does not show, so a reader that got stricter takes
// the board, the chats or the agents away from someone who only installed an update. Each file in
// `test/saved` is as the app of that version wrote it. Do not change one: when the form of a file
// changes, the new version gets a folder of its own beside it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { known as activityOf } from '../src/main/engine/activity';
import { known as agentsOf } from '../src/main/engine/agents';
import { known as beaconOf } from '../src/main/engine/beacon';
import { known as boardOf } from '../src/main/engine/board';
import { known as chatsOf } from '../src/main/engine/chat';
import { kept as directionsOf } from '../src/main/engine/direct';
import { known as helmOf, pastOf } from '../src/main/engine/helm';
import { load as profileOf } from '../src/main/engine/profile';
import { list } from '../src/main/engine/project';
import { stateOf as releaseOf } from '../src/main/engine/release';
import { stateOf as servicesOf } from '../src/main/engine/services';
import { known as signalOf } from '../src/main/engine/signal';
import { usageSummary } from '../src/main/engine/usage';
import { readPrefs } from '../src/main/prefs';

const saved = fileURLToPath(new URL('saved', import.meta.url));
const name = 'menuwise';

describe.each(fs.readdirSync(saved))('what version %s kept of a project', (version) => {
  let home: string;
  let root: string;
  let folder: string;
  beforeEach(() => {
    // A copy: a reader may write.
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-saved-'));
    fs.cpSync(path.join(saved, version), home, { recursive: true });
    root = path.join(home, 'projects');
    folder = path.join(root, name);
  });
  afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

  const file = (one: string) =>
    JSON.parse(fs.readFileSync(path.join(folder, `${one}.json`), 'utf8')) as Record<
      string,
      unknown
    >;

  it('is the project, with what was read of it', () => {
    expect(list(root)).toMatchObject([{ name, ...file('project') }]);
    const { agents, ...rest } = file('profile');
    const read = profileOf(folder);
    expect(read).toMatchObject(rest);
    expect(
      Object.fromEntries(read?.agents.map(({ id, fits, why }) => [id, { fits, why }]) ?? []),
    ).toEqual(agents);
  });

  it('is the whole board, with all that was done for each task', () => {
    const { tasks, last } = boardOf(name, root);

    expect({ tasks, last }).toEqual(file('board'));
  });

  it('is each draft of Signal, so that nobody is proposed twice', () => {
    const { drafts, last } = signalOf(name, root);

    expect({ drafts, last }).toEqual(file('signal'));
  });

  it("is each agent of the owner's own, with its assignment", () => {
    expect(agentsOf(name, root).agents).toMatchObject(file('agents')['agents'] as object[]);
  });

  it('is each chat, and what the owner told the agents', () => {
    const { chats, readable } = chatsOf(name, root);

    expect(readable).toBe(true);
    expect(chats.sort((a, b) => a.id - b.id)).toEqual(
      (file('chat')['chats'] as object[]).map((chat) => ({ ...chat, answering: false })),
    );
    expect(directionsOf(folder)).toEqual(file('directions')['directions']);
  });

  it('is what Helm did, and each switch', () => {
    const { on, forge, radar, beacon, signal, rounds, starts } = file('helm');
    const helm = helmOf(name, root);

    expect(helm).toMatchObject({
      on,
      forge: { on: forge },
      radar: { on: radar },
      beacon: { on: beacon },
      signal: { on: signal },
      rounds,
    });
    // The limit of a day rests on these, and that no task is given twice.
    expect(pastOf(folder).starts).toEqual(starts);
    expect(releaseOf(folder)).toEqual(file('release'));
    expect(servicesOf(folder)).toEqual(file('services'));
  });

  it('is how the runs ended, and the log', () => {
    const { last, topics } = beaconOf(name, root);

    expect({ last, topics }).toEqual(file('growth'));
    const log = activityOf(name, root);
    for (const line of file('activity')['entries'] as unknown[]) expect(log).toContainEqual(line);
  });

  it('is the usage and the settings of the app', () => {
    const { week } = usageSummary(home, new Date(2026, 11, 22, 12));

    expect(week).toMatchObject({ runs: 4, input: 150_000, cached: 90_000, output: 5000 });
    expect(readPrefs(home)).toEqual({ notifications: false });
  });
});
