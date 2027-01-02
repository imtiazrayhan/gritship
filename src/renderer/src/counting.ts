// What the page counts and picks out of what the app said. Nothing here is a sentence, and nothing
// asks the app, so all of it can be tested without a window. The days are those of this Mac.
import { confirmed, releaseProblem } from '../../shared/deployment';
import type { Ended, Entry, Ranged, Searched } from '../../shared/activity';
import type { Agents } from '../../shared/agents';
import type { Checks, Forged, Released, Task } from '../../shared/board';
import type { Forge } from '../../shared/forge';
import type { End } from '../../shared/helm';
import type { Release } from '../../shared/release';
import type { Draft } from '../../shared/signal';
import { repairGroups, scheduledPull } from '../../shared/sentinel';
import { setAside } from '../../shared/stuck';
import type { Facts } from './desk';
import type { Tone } from './Parts';
import { needsApproval, ordered } from './planning';
import { whoIs, type ActivityWho, type Who } from './route';
import { wait } from './steering';

/** What is out of the usual with a task: the badge that its row has. */
export interface Standing {
  /** works: an agent is on it. aside: Helm leaves it alone. The others wait for the user. */
  kind:
    | 'works'
    | 'aside'
    | 'question'
    | 'check'
    | 'release'
    | 'trial'
    | 'change'
    | 'stopped'
    | 'approval'
    | 'owner';
  text: string;
  tone: Tone;
}

/**
 * True when a check of the project ran on a change and failed because of it. A check that
 * fails on the repo without the change too is no failure of the change.
 */
export const failing = (checks: Checks | null | undefined): boolean =>
  checks?.ran === true && checks.steps.some((step) => !step.ok && !step.alone);

export const trialNotRun = (out: Extract<Released, { ok: true }>): boolean =>
  out.test === 'held' && out.expectsTrial === true && out.trial?.end?.ran === false;

function deploymentWarning(out: Extract<Released, { ok: true }>): string | null {
  if (!out.deployment || confirmed(out)) return null;
  return out.deployment.revision ? 'Different build' : 'Unconfirmed';
}

function trialWarning(out: Extract<Released, { ok: true }>): string | null {
  if (!trialNotRun(out)) return null;
  return out.deployment ? 'Live check not run' : releaseProblem(out);
}

export const releaseIssue = (kind: Standing['kind'] | undefined): boolean =>
  kind === 'release' || kind === 'trial';

/** True when a task that stands so waits for the user. */
export const needsYou = (stands: Standing | null): boolean =>
  stands !== null && stands.kind !== 'works' && stands.kind !== 'aside';

/** The badge of a task, or null when nothing is out of the usual with it. */
export function standing(
  task: Task,
  { helm, forge, beacon }: Pick<Facts, 'helm' | 'forge'> & Partial<Pick<Facts, 'beacon'>>,
): Standing | null {
  if (task.closed) return null;
  if (beacon?.work?.task === task.id) {
    return { kind: 'works', text: 'Beacon is working', tone: 'violet' };
  }
  if (forge.task === task.id) return { kind: 'works', text: 'Forge is working', tone: 'violet' };
  if (setAside(task)) return { kind: 'aside', text: 'Set aside', tone: 'grey' };
  if (wait(task, helm?.waits ?? []) === 'you') {
    return { kind: 'question', text: 'Question for you', tone: 'blue' };
  }
  const did = task.forged;
  if (needsApproval(task)) return { kind: 'approval', text: 'Needs approval', tone: 'blue' };
  const next = scheduledPull(task, helm?.sentinel?.work);
  if (next === 'shared')
    return { kind: 'change', text: 'Waiting for shared checks', tone: 'amber' };
  if (next) {
    const text = {
      review: 'Sentinel review queued',
      fix: 'PR repair queued',
      update: 'Branch update queued',
      recheck: 'PR recheck queued',
      retry: 'Sentinel will retry',
      merge: 'Merge queued',
      close: 'PR closing queued',
    }[next];
    return { kind: 'works', text, tone: 'violet' };
  }
  if (helm?.retries?.includes(task.id))
    return { kind: 'works', text: 'Retry scheduled', tone: 'violet' };
  if (!did) {
    // High-priority findings that Forge or Beacon cannot fix alone also need the user's attention.
    if (task.priority === 'p1' && task.auto === false && task.by !== 'you') {
      return { kind: 'owner', text: 'Needs you', tone: 'blue' };
    }
    return null;
  }
  if (!did.ok) {
    // Helm gives a task again for which no AI was there. So it does not wait for the user.
    return did.why === 'later'
      ? null
      : {
          kind: 'stopped',
          text: did.worker === 'beacon' ? 'Beacon stopped' : 'Forge stopped',
          tone: 'amber',
        };
  }
  if (task.repairs?.base?.passed && did.opened?.ok && !did.opened.end)
    return { kind: 'change', text: 'Default branch passed · Review PR', tone: 'blue' };
  if (failing(did.checks)) return { kind: 'check', text: 'Check failed', tone: 'amber' };
  if (did.opened?.ok && did.opened.end?.as === 'closed') {
    return { kind: 'change', text: 'Pull request closed', tone: 'blue' };
  }
  if (!did.released?.ok) return { kind: 'change', text: 'Change to review', tone: 'blue' };
  const warning = trialWarning(did.released);
  if (warning) return { kind: 'trial', text: warning, tone: 'amber' };
  const problem = releaseProblem(did.released);
  return problem ? { kind: 'release', text: problem, tone: 'amber' } : null;
}

/** The open tasks that wait for the user, the most important first. */
export function waitsForYou(
  facts: Pick<Facts, 'board' | 'helm' | 'forge'> & Partial<Pick<Facts, 'beacon'>>,
): Task[] {
  return ordered((facts.board?.tasks ?? []).filter((task) => needsYou(standing(task, facts))));
}

/** Count the shared repair once on project summaries. Tasks keeps the full list. */
export function waitingDecisions(facts: Parameters<typeof waitsForYou>[0]) {
  const waits = waitsForYou(facts).flatMap((task) => {
    const stands = standing(task, facts);
    return stands ? [{ task, stands }] : [];
  });
  const { repairs, folded } = repairGroups(
    facts.board?.tasks ?? [],
    waits.map((w) => w.task),
    facts.helm?.sentinel,
  );
  return waits
    .filter(({ task, stands }) => stands.kind !== 'change' || !folded.has(task.id))
    .map(({ task, stands }) => ({ task, stands, count: repairs.get(task.id) ?? 0 }))
    .sort(
      (a, b) =>
        Number(releaseIssue(b.stands.kind)) - Number(releaseIssue(a.stands.kind)) ||
        b.count - a.count,
    );
}

/** The outreach drafts from Signal that still wait for the user to review and send or dismiss. */
export function waitingDrafts(facts: Pick<Facts, 'signal'>): Draft[] {
  return (facts.signal?.drafts ?? []).filter((draft) => !draft.closed);
}

// A branch review and its board task represent one decision. Keep unlinked PRs visible.
export function pullDecisions(
  facts: Pick<Facts, 'pulls' | 'board' | 'forge' | 'helm'>,
  decisions = waitingDecisions(facts),
) {
  const ids = new Set(decisions.map(({ task }) => task.id));
  const linked = new Set(
    decisions.flatMap(({ task }) => {
      const made = task.forged;
      return made?.ok && made.opened?.ok ? [made.opened.number] : [];
    }),
  );
  return (facts.pulls?.pulls ?? []).filter(
    (pr) => pr.next === 'owner' && !linked.has(pr.number) && !(pr.task && ids.has(pr.task.id)),
  );
}

/** Every open item across a project that waits for a decision from the user. */
export function totalWaiting(
  facts: Pick<Facts, 'board' | 'helm' | 'forge' | 'signal' | 'pulls'> &
    Partial<Pick<Facts, 'beacon'>>,
  decisions = waitingDecisions(facts).length,
): number {
  return (
    decisions +
    pullDecisions(facts).length +
    waitingDrafts(facts).filter((d) => d.tried).length +
    (facts.helm?.asks === true ? 1 : 0)
  );
}

/** A task with the change that Forge or Beacon made for it. */
export type ChangedTask = Task & { forged: Extract<Forged, { ok: true }> };

/** The tasks with a change of Forge or Beacon, open and closed, the newest change first. */
export function changes(tasks: readonly Task[]): ChangedTask[] {
  return tasks
    .filter((task): task is ChangedTask => task.forged?.ok === true)
    .sort((a, b) => b.forged.at.localeCompare(a.forged.at));
}

/** The midnight at which the day of a moment began on this Mac. `back` counts days before it. */
export function dayOf(at: string | Date, back = 0): number {
  const date = new Date(at);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - back).getTime();
}

/** One change that got to GitHub, on the day that began at `day`. */
export interface Push {
  task: number;
  day: number;
}

/** The ends of the work of Forge or Beacon that left a branch on GitHub. */
export const PUSHED: readonly End[] = ['pushed', 'unreleased', 'released', 'broke', 'failing'];

/**
 * The changes that got to GitHub, each task once a day. The log has the ones of Forge and Beacon
 * that GritShip pushed by itself. A push with the button is only on its task, until an agent works on
 * that task again.
 */
export function pushes(tasks: readonly Task[], log: readonly Entry[] | null): Push[] {
  const ends = (log ?? []).filter(
    (one): one is Ended => one.did === 'ended' && PUSHED.includes(one.end),
  );
  const all = [
    ...ends.map(({ task, at }) => ({ task, day: dayOf(at) })),
    ...tasks.flatMap(({ id, forged }) => {
      const push = forged?.ok ? forged.pushed : undefined;
      if (!push?.ok) return [];
      // The end of that work is in the log already, perhaps on the next day.
      const there = ends.some(({ task, at }) => task === id && at >= push.at);
      return there ? [] : [{ task: id, day: dayOf(push.at) }];
    }),
  ];
  return all.filter(
    (one, n) => all.findIndex((other) => other.task === one.task && other.day === one.day) === n,
  );
}

/** The pushes since Monday. */
export function week(all: readonly Push[], now = new Date()): Push[] {
  const monday = dayOf(now, (now.getDay() + 6) % 7);
  return all.filter(({ day }) => day >= monday && day <= now.getTime());
}

/** How many changes were pushed on each of the last 14 days, today last. */
export function chart(all: readonly Push[], now = new Date()): { day: number; count: number }[] {
  return Array.from({ length: 14 }, (_, n) => {
    const day = dayOf(now, 13 - n);
    return { day, count: all.filter((one) => one.day === day).length };
  });
}

/**
 * The lines of one agent, the newest first. One of the user's own is found by its number, and
 * needs `agents`: the numbers begin anew when the user deletes agents.json. What is older than the
 * agent that has the number now was done by another one.
 */
export function linesOf(
  log: readonly Entry[] | null,
  who: ActivityWho,
  agents?: Agents | null,
): Entry[] {
  const added = agents?.agents.find(({ id }) => id === who)?.added;
  const since = added ? Date.parse(added) : 0;
  return (log ?? []).filter(
    (one) =>
      (whoIs(one.who) === who || (one.did === 'note' && whoIs(one.to) === who)) &&
      Date.parse(one.at) >= since,
  );
}

/** A run of an agent that adds something, as the log has it. */
export type Run = Ranged | Searched;

/** The runs of one agent, as `linesOf` finds them. */
export function runsOf(log: readonly Entry[] | null, who: Who, agents?: Agents | null): Run[] {
  return linesOf(log, who, agents).filter(
    (one): one is Run => one.did === 'ran' || one.did === 'sought',
  );
}

/** The tasks that a run added, as they are now. */
export function filed(tasks: readonly Task[], { who, at }: Ranged): Task[] {
  return tasks.filter(({ added, by, agent }) => {
    if (added !== at || by === 'you') return false;
    if (typeof who === 'object') return typeof agent === 'object' && agent.id === who.id;
    return who === 'beacon' ? agent === 'growth' : !agent;
  });
}

/** The drafts that a run of Signal wrote, as they are now. */
export const written = (drafts: readonly Draft[], { at }: Searched): Draft[] =>
  drafts.filter(({ added }) => added === at);

/** One of the five steps on the way of a change. */
export interface Stage {
  name: string;
  /** How it stands, in one or two words. */
  text: string;
  /** now: it goes on. bad: it failed, or left something for the user. open: it did not come yet, or does not come. */
  state: 'done' | 'now' | 'bad' | 'open';
}

/** Where on the way Forge is at each step of its work. */
const PLACES: Record<NonNullable<Forge['step']>, number> = {
  sources: 0,
  code: 0,
  fix: 0,
  checks: 1,
  read: 2,
  push: 3,
  open: 3,
  release: 4,
  trial: 4,
  // Every step is over then, and the pictures are none of them.
  pictures: -1,
};

const YET = { text: 'Not yet', state: 'open' } as const;
type Stands = Omit<Stage, 'name'>;

// The compact changes list, progress strip and full check report must agree.
export function checkGap(checks: Extract<Checks, { ran: true }>) {
  if (checks.workflow?.status === 'failed') return 'Workflow failed';
  if (checks.steps.some((step) => step.empty)) return 'No tests ran';
  if (
    !checks.steps.length ||
    checks.left?.length ||
    checks.marks ||
    checks.workflow?.status === 'unavailable'
  )
    return 'Incomplete';
}

function checked(checks: Checks | undefined): Stands {
  if (!checks) return YET;
  if (failing(checks)) return { text: 'Failed', state: 'bad' };
  // What ran and counts passed. A check that fails without the change too is set aside.
  if (checks.ran) {
    const gap = checkGap(checks);
    if (gap) return { text: gap === 'Workflow failed' ? 'Failed' : gap, state: 'bad' };
    return {
      text: checks.steps.some((step) => step.alone) ? 'Passed in part' : 'Passed',
      state: 'done',
    };
  }
  // A repo without a check is no fault. Any other reason is.
  return checks.why === 'none'
    ? { text: 'None', state: 'open' }
    : { text: 'Not run', state: 'bad' };
}

function read(review: ChangedTask['forged']['review']): Stands {
  if (!review) return YET;
  if (!review.read) return { text: 'Failed', state: 'bad' };
  const { found, then, left, again } = review;
  if (!found.length) return { text: 'Nothing found', state: 'done' };
  if (then !== 'fixed') return { text: `${found.length} found`, state: 'bad' };
  // What still stands after the correction: what the agent did not follow, or what a reader of
  // the corrected change found.
  const open = left?.length ?? (again?.read ? again.found.length : 0);
  return open
    ? { text: `${open} found`, state: 'bad' }
    : { text: `${found.length} corrected`, state: 'done' };
}

function pulled({ pushed, opened, released }: ChangedTask['forged']): Stands {
  // The main branch has the change, so GitHub has nothing to pull.
  if (released?.ok) return { text: 'Not needed', state: 'open' };
  if (opened?.ok && opened.end) {
    return opened.end.as === 'merged'
      ? { text: 'Merged', state: 'done' }
      : { text: 'Closed', state: 'bad' };
  }
  // The user can have merged it since the last look at GitHub, so this does not say "Open".
  if (opened?.ok) return { text: 'Opened', state: 'done' };
  if (!pushed) return YET;
  if (!pushed.ok) return { text: 'Not pushed', state: 'bad' };
  return { text: 'Not made', state: opened ? 'bad' : 'open' };
}

function shipped(released: Released | undefined, on: boolean): Stands {
  if (!released) return on ? YET : { text: 'Off', state: 'open' };
  if (!released.ok) return { text: 'Not released', state: 'bad' };
  if (released.test === 'unmonitored' && !released.undo) return { text: 'On main', state: 'open' };
  const trial = trialWarning(released);
  if (trial) return { text: trial, state: 'bad' };
  const problem = releaseProblem(released);
  if (problem === 'Release failed')
    return { text: released.undo?.ok ? 'Undone' : 'Failed', state: 'bad' };
  if (problem === 'Live check did not run' || problem === 'Site unavailable')
    return { text: problem, state: 'bad' };
  const warning = deploymentWarning(released) ?? problem;
  return warning ? { text: warning, state: 'bad' } : { text: 'Released', state: 'done' };
}

/** The five steps of the way of a change, and how far it got. */
export function steps(
  task: Task,
  forge: Forge,
  release: Release | null,
  beaconWork?: Forge | null,
): Stage[] {
  const step =
    forge.task === task.id ? forge.step : beaconWork?.task === task.id ? beaconWork.step : null;
  // New work begins from the newest state of the repo, so the change that is there counts no more.
  const last = step === 'sources' || step === 'code' ? undefined : task.forged;
  const did = last?.ok ? last : null;
  const files = did ? did.files.length + did.more : 0;
  const all: Stage[] = [
    {
      name: 'Change',
      ...(did
        ? { text: files === 1 ? '1 file' : `${files} files`, state: 'done' as const }
        : last
          ? { text: 'Stopped', state: 'bad' as const }
          : YET),
    },
    { name: 'Checks', ...checked(did?.checks) },
    { name: 'Code review', ...read(did?.review) },
    { name: 'Pull request', ...(did ? pulled(did) : YET) },
    { name: 'Release', ...shipped(did?.released, release?.on === true) },
  ];
  return all.map((one, n) =>
    step && PLACES[step] === n ? { ...one, text: 'Running', state: 'now' } : one,
  );
}
