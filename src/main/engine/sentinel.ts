import crypto from 'node:crypto';
import path from 'node:path';
import { initiativeOf, verified, waitingForStep } from '../../shared/initiative';
import { affectedByCheck } from '../../shared/repairs';
import type { Task, Worker } from '../../shared/board';
import type { Request, Sentinel } from '../../shared/sentinel';
import { isRecord } from './ask';
import { followed, known as board, rechecked } from './board';
import { apart } from './diffGate';
import { halted, withScope } from './exec';
import { atWork, checkPull, clear, repairPull } from './forge';
import { jobs } from './jobs';
import { find, short } from './profile';
import { projectsRoot } from './project';
import { fine, stateOf as release } from './release';
import { entry, linked } from './sentinelGate';
import { github, numbered, type Remote } from './sentinelGit';
import { policy, savePolicy } from './sentinelPolicy';
import { review } from './sentinelReview';
import { load, log, matches, save, valid, type RecordOfPull } from './sentinelState';
import { stateOf } from './services';

const busy = new Map<string, string>();
const reason = (err: unknown) =>
  short(err instanceof Error ? err.message : '') || 'Sentinel could not complete the request.';

function locate(value: unknown, root: string) {
  const project = find(value, root);
  if (!project?.repo) throw new Error('Select a project with a GitHub repository.');
  return { name: project.name, folder: path.join(root, project.name), repo: project.repo };
}

export function known(value: unknown, root = projectsRoot): Sentinel {
  const { name, folder, repo } = locate(value, root);
  const settings = policy(folder);
  const info = { ...settings, github: stateOf(folder).github, busy: busy.get(folder) ?? null };
  try {
    const { at, error, pulls, history } = load(folder, repo);
    const tasks = board(name, root).tasks;
    return {
      ...info,
      at,
      error,
      history,
      pulls: pulls.map((item) => entry(folder, item, settings, tasks)),
    };
  } catch (error) {
    return { ...info, at: null, error: reason(error), history: [], pulls: [] };
  }
}

export function pullPage(name: unknown, id: unknown, root = projectsRoot) {
  const repo = find(name, root)?.repo;
  return repo && numbered(id) ? repo + '/pull/' + id : null;
}

export function configure(value: unknown, next: unknown, root = projectsRoot) {
  const { folder } = locate(value, root);
  savePolicy(folder, next);
  return known(value, root);
}

// Store neither the PR body nor the patch. A change in intent also invalidates a
// review, even if the commits are the same.
function current(remote: Remote, tasks: Task[], old?: RecordOfPull): RecordOfPull {
  const { body, state, ...pr } = remote;
  if (state !== 'OPEN') throw new Error('This PR is no longer open. Refresh the list.');
  const task = linked(pr, tasks);
  const context = crypto
    .createHash('sha256')
    .update(
      JSON.stringify([
        pr.title,
        body,
        pr.branch,
        pr.fork,
        pr.main,
        pr.files,
        pr.additions,
        pr.deletions,
        task?.id,
        task?.title,
        task?.why,
        task?.todo,
        task?.done,
        task && initiativeOf(tasks, task.id)?.acceptance,
      ]),
    )
    .digest('hex');
  if (old && matches(old.pr, pr) && old.context === context && !pr.draft && !old.pr.draft)
    return { ...old, pr };
  // A fix can arrive outside the board. A change of base is a reason to run
  // fresh checks on the same branch, never evidence that the failure is gone.
  const baseChanged =
    old &&
    old.pr.head === pr.head &&
    old.pr.branch === pr.branch &&
    old.pr.target === pr.target &&
    old.pr.base !== pr.base;
  return {
    pr,
    context,
    held: old?.held ?? false,
    attempts: old?.attempts ?? 0,
    ...(baseChanged && { baseChanged: true as const }),
  };
}

interface Io {
  root: string;
  remote: ReturnType<typeof github>;
  review: typeof review;
  repair: typeof repairPull;
  recheck: typeof checkPull;
  look: (url: string, revision?: (commit: string) => void) => Promise<boolean>;
  /** Supplied only by Helm. Re-read switches after each wait. */
  automatic: (worker?: Worker) => boolean;
  correcting: (worker: Worker) => void;
}

function requested(value: unknown): value is Request {
  return (
    isRecord(value) &&
    valid(value) &&
    ['review', 'merge', 'fix', 'hold', 'resume'].some((action) => value.action === action)
  );
}

export function refresh(name: unknown, io: Partial<Io> = {}) {
  return run(name, null, io);
}

export function act(name: unknown, action: unknown, io: Partial<Io> = {}) {
  if (!requested(action)) throw new Error('Select an exact pull request revision.');
  return run(name, action, io);
}

async function run(value: unknown, action: Request | null, io: Partial<Io>): Promise<Sentinel> {
  const root = io.root ?? projectsRoot;
  const { name, repo, folder } = locate(value, root);
  const view = () => known(name, root);
  if (busy.has(folder))
    return { ...view(), error: 'Sentinel is busy. Wait for the current operation.' };
  const state = load(folder, repo);
  const remote = io.remote ?? github(repo);
  const look = io.look ?? ((url, revision) => fine(url, undefined, undefined, revision));
  const mode = policy(folder).mode;
  const tasks = () => board(name, root).tasks;
  const active = (worker?: Worker) =>
    mode !== 'off' &&
    !jobs.waiting &&
    !halted() &&
    mode === policy(folder).mode &&
    stateOf(folder).github &&
    find(name, root)?.repo === repo &&
    (!io.automatic || io.automatic(worker));
  const check = () => {
    if (!active())
      throw new Error(
        'Sentinel is paused. Check the mode, GitHub connection and autopilot settings.',
      );
  };
  const checkpoint = () => save(folder, state);
  const describe = (item: RecordOfPull) => entry(folder, item, policy(folder), tasks());
  const replace = (item: RecordOfPull) => {
    const at = state.pulls.findIndex((x) => x.pr.number === item.pr.number);
    if (at < 0) throw new Error('Refresh to find this pull request.');
    state.pulls[at] = item;
    checkpoint();
  };

  async function read(item: RecordOfPull, pr: Remote) {
    check();
    busy.set(folder, 'Reviewing #' + pr.number);
    delete item.review;
    delete item.problem;
    checkpoint();
    try {
      const diff = await remote.diff(pr);
      check();
      const all = tasks();
      const task = linked(pr, all);
      const result = await (io.review ?? review)(
        folder,
        pr,
        diff.patch,
        task && { ...task, initiative: initiativeOf(all, task.id) },
      );
      check();
      item.review = { ...result, owner: result.owner || diff.owner };
      log(
        state,
        pr,
        item.review.owner
          ? 'Owner review needed.'
          : result.findings.length
            ? 'Changes requested by Sentinel.'
            : 'Reviewed by Sentinel.',
        undefined,
        item.review,
      );
    } catch (error) {
      item.problem = reason(error);
      log(state, pr, item.problem);
    }
    checkpoint();
  }

  async function fresh(old: RecordOfPull) {
    check();
    const pr = await remote.view(old.pr.number);
    check();
    const item = current(pr, tasks(), old);
    replace(item);
    if (!matches(pr, old.pr) || item.context !== old.context)
      throw new Error('The PR changed. Review the new revision first.');
    return { item, pr };
  }

  async function perform(old: RecordOfPull, kind: 'merge' | 'fix' | 'review') {
    const automatic = !!io.automatic;
    const origin = automatic ? 'Sentinel' : 'You';
    busy.set(folder, `Checking #${old.pr.number}`);
    if (kind !== 'review' && mode !== 'assisted' && mode !== 'autonomous')
      throw new Error('Review only mode cannot merge or request corrections.');
    const before = release(folder);
    if (automatic && kind === 'merge' && (!before.url || !(await look(before.url))))
      throw new Error('The live page did not answer. Automatic merge paused.');
    const { item, pr } = await fresh(old);
    if (pr.draft || item.held) throw new Error('Resume the PR or mark it ready before continuing.');
    if (kind === 'review') return read(item, pr);
    const now = describe(item);
    const task = now.task;
    if (
      automatic &&
      (mode !== 'autonomous' ||
        now.manual.length ||
        before.url !== release(folder).url ||
        !active(task?.worker))
    )
      return;
    if (kind === 'fix') {
      if (!now.canFix || !task || !item.review)
        throw new Error('This change cannot be corrected automatically.');
      busy.set(folder, 'Requesting changes on #' + pr.number);
      item.attempts++;
      io.correcting?.(task.worker);
      log(
        state,
        pr,
        origin + ' requested a correction from ' + (task.worker === 'forge' ? 'Forge.' : 'Beacon.'),
      );
      checkpoint();
      const result = await (io.repair ?? repairPull)(
        name,
        task.id,
        {
          head: pr.head,
          ...(pr.merge === 'conflicts' && { base: pr.base }),
          found: [
            ...(pr.merge === 'conflicts'
              ? [
                  'Resolve the text conflict, keeping the current default branch changes and the intended behavior of this task.',
                ]
              : []),
            ...(pr.ci === 'failed'
              ? [
                  'GitHub CI failed for this revision. Fix only a cause you can verify in this change. Do not weaken checks. If the cause is unclear, report the blocker.',
                ]
              : []),
            ...item.review.findings,
          ],
          allowed: () => {
            if (!active(task.worker)) return false;
            if (!automatic) return true;
            const current = release(folder);
            return (
              policy(folder).requirePull &&
              current.on &&
              current.url === before.url &&
              !current.script
            );
          },
        },
        { root },
      );
      if (!result.ok)
        throw new Error('Correction could not start. ' + (result.detail ?? result.why));
      const changed = result.board.tasks.find((t) => t.id === task.id)?.forged;
      if (!changed?.ok || !changed.pushed?.ok || changed.pushed.commit === pr.head)
        throw new Error('No new revision was pushed. Check task #' + task.id + '.');
      check();
      const updated = await remote.view(pr.number);
      const next = current(updated, tasks(), item);
      replace(next);
      if (updated.head !== changed.pushed.commit || !linked(updated, tasks()))
        throw new Error('The corrected branch changed. Refresh to review it.');
      if (!updated.draft && !next.held) await read(next, updated);
      return;
    }
    if (!item.review || now.blockers.length)
      throw new Error(now.blockers[0] ?? 'Review this PR before merging.');
    const linkedTask = linked(pr, tasks());
    // A crash or lost response cannot repeat an unattended write. Leave the
    // hold in place until the PR disappears or the owner explicitly resumes it.
    item.held = true;
    busy.set(folder, 'Merging #' + pr.number);
    log(state, pr, origin + ' requested a merge into ' + pr.target + '.');
    checkpoint();
    check();
    const commit = await remote.merge(pr, pr.method);
    state.pulls = state.pulls.filter((x) => x.pr.number !== pr.number);
    log(state, pr, origin + ' merged into ' + pr.target + '.', commit);
    checkpoint();
    await complete(pr, linkedTask, new Date().toISOString());
  }

  async function complete(pr: Remote, linkedTask: Task | undefined, at: string) {
    const made = linkedTask?.forged;
    if (
      linkedTask &&
      !linkedTask.closed &&
      made?.ok &&
      made.opened?.ok &&
      made.opened.end?.as !== 'merged' &&
      made.pushed?.ok &&
      at >= made.pushed.at &&
      !atWork(folder, linkedTask.id)
    ) {
      const latest = linked(pr, tasks());
      if (
        latest?.id !== linkedTask.id ||
        latest.forged?.at !== made.at ||
        !followed(
          name,
          linkedTask.id,
          made.at,
          {
            ...made.opened,
            end: { as: 'merged', at },
          },
          root,
        ).ok
      )
        throw new Error('Merged. The task changed and needs reconciliation.');
      await clear(name, root);
    }
  }

  function candidate({ pr, held, review, problem, baseChanged }: RecordOfPull) {
    if (
      held ||
      problem ||
      !review ||
      pr.draft ||
      !pr.main ||
      pr.merge !== 'clean' ||
      pr.ci !== 'passed' ||
      release(folder).workflow
    )
      return;
    const all = tasks();
    const task = linked(pr, all);
    const made = task?.forged;
    if (
      !task?.auto ||
      task.outside ||
      task.closed ||
      !made?.ok ||
      made.cleared ||
      made.released ||
      !made.opened?.ok ||
      made.opened.end ||
      !active(made.worker ?? 'forge') ||
      atWork(folder, task.id) ||
      waitingForStep(all, task.id)
    )
      return;
    const checks = made.checks;
    if (
      !checks?.ran ||
      checks.left.length ||
      checks.marks ||
      checks.workflow ||
      checks.steps.some((s) => s.empty || (!s.ok && !s.alone))
    )
      return;
    const failed = checks.steps.filter((s) => !s.ok);
    // A closed card is not evidence that the same script passed on a landed repair.
    if (failed.length && !baseChanged) {
      const fixed = new Set<string>();
      for (const repair of all) {
        const change = repair.forged;
        if (!repair.repairs || !change?.ok || !change.checks?.ran || !verified(repair)) continue;
        const landed = change.released?.ok
          ? change.released.at
          : change.opened?.ok && change.opened.end?.at;
        if (
          landed &&
          Date.parse(landed) > Date.parse(checks.at) &&
          change.checks.steps.some((step) => step.name === repair.repairs?.script && step.ok)
        )
          fixed.add(repair.repairs.script);
      }
      if (!failed.every((s) => fixed.has(s.name))) return;
    } else if (
      !failed.length &&
      (!checks.against || (checks.against.head === pr.head && checks.against.base === pr.base))
    )
      return;
    return { id: task.id, at: made.at, worker: made.worker ?? 'forge', checks };
  }

  async function retry(old: RecordOfPull) {
    const { item, pr } = await fresh(old);
    const start = candidate(item);
    if (!start || item.retried === start.checks.at) return;
    busy.set(folder, 'Rechecking #' + pr.number);
    // Checkpoint before starting the sandbox. A failed run must not spin every round.
    item.retried = start.checks.at;
    checkpoint();
    const result = await (io.recheck ?? checkPull)(
      name,
      start.id,
      pr.head,
      pr.base,
      () => active(start.worker),
      { root },
    );
    if (
      !result?.ran ||
      result.left.length ||
      result.marks ||
      result.workflow ||
      result.steps.some((s) => !s.ok || s.empty) ||
      !start.checks.steps.every((one) => result.steps.some((s) => s.name === one.name))
    ) {
      log(state, pr, 'Local recheck did not pass. The original checks still apply.');
      return;
    }
    const end = candidate((await fresh(item)).item);
    if (
      !end ||
      end.id !== start.id ||
      end.at !== start.at ||
      end.checks.at !== start.checks.at ||
      !rechecked(
        name,
        start.id,
        start.at,
        start.checks.at,
        { ...result, against: { head: pr.head, base: pr.base } },
        apart(start.checks.steps),
        root,
      ).ok
    )
      throw new Error('The task changed during checks. The result was discarded.');
    log(state, pr, 'Local checks passed on the proposed merge.');
  }

  async function scan() {
    busy.set(folder, 'Checking GitHub');
    const rows = await remote.list();
    check();
    const all = tasks();
    // Spend the bounded review batch on changes that unblock the team first.
    if (io.automatic) {
      const affected = affectedByCheck(all);
      const rank = (pr: Remote) => {
        const task = linked(pr, all);
        if (!task) return 3;
        if (task.repairs) return -(affected.get(task.repairs.script)?.length ?? 0);
        return initiativeOf(all, task.id) ? 1 : 2;
      };
      rows.sort((a, b) => rank(a) - rank(b) || a.number - b.number);
    }
    const prior = new Map(state.pulls.map((item) => [item.pr.number, item]));
    const absent = new Map(state.absent?.map((item) => [item.number, item]));
    state.pulls = rows.map((pr) => {
      const item = current(pr, all, prior.get(pr.number));
      const was = absent.get(pr.number);
      prior.delete(pr.number);
      absent.delete(pr.number);
      return was ? { ...item, held: was.held, attempts: was.attempts } : item;
    });
    for (const { pr, held, attempts } of prior.values())
      absent.set(pr.number, { number: pr.number, held, attempts });
    state.absent = [...absent.values()];
    state.at = new Date().toISOString();
    checkpoint();
    // Resolve missing entries separately. A failed read is no evidence of
    // closure. Retry later without repeating a merge whose reply was lost.
    for (const item of state.absent.filter((one) => !one.closed).slice(0, 20)) {
      check();
      const latest = await remote.view(item.number).catch(() => null);
      if (!latest || latest.state === 'OPEN') continue;
      if (latest.state === 'MERGED') {
        if (latest.mergedAt) await complete(latest, linked(latest, tasks()), latest.mergedAt);
        log(state, latest, 'Merged on GitHub.', latest.mergeCommit);
        absent.delete(item.number);
      } else {
        log(state, latest, 'Closed on GitHub.');
        if (item.held || item.attempts) item.closed = true;
        else absent.delete(item.number);
      }
    }
    state.absent = [...absent.values()];
    checkpoint();
    // Cap plan use in busy repositories. An incomplete diff can be retried by hand.
    let left = 3;
    for (const [i, item] of state.pulls.entries()) {
      if (!item.review && !item.problem && !item.held && !item.pr.draft) {
        await read(item, rows[i]!);
        if (!--left) break;
      }
    }
    check();
    const last = state.history.find((x) => x.commit);
    const live = release(folder);
    if (
      last &&
      !last.confirmed &&
      live.on &&
      live.url &&
      Date.now() - Date.parse(last.at) < 86_400_000
    ) {
      let observed: string | undefined;
      if (
        (await look(live.url, (sha) => {
          observed = sha;
        })) &&
        observed === last.commit
      )
        last.confirmed = true;
    }
    // A manual refresh is always read-only on GitHub. Helm takes at most one
    // action, since one merge can change the base of every other PR.
    if (mode === 'autonomous' && io.automatic) {
      for (const item of state.pulls) {
        const next = candidate(item);
        if (next && item.retried !== next.checks.at) return retry(item);
        const now = describe(item);
        if (!now.task || now.manual.length || !active(now.task.worker)) continue;
        if (!now.blockers.length) return perform(item, 'merge');
        if (now.canFix) return perform(item, 'fix');
      }
    }
  }

  busy.set(folder, 'Starting Sentinel');
  try {
    await withScope(name, async () => {
      check();
      state.error = null;
      if (!action) return scan();
      const item = state.pulls.find((x) => matches(x.pr, action));
      if (!item) throw new Error('The selected revision is out of date. Refresh and review again.');
      if (action.action === 'hold' || action.action === 'resume') {
        item.held = action.action === 'hold';
        log(state, item.pr, item.held ? 'You put this PR on hold.' : 'You resumed this PR.');
        return;
      }
      return perform(item, action.action);
    });
  } catch (error) {
    state.error = reason(error);
    if (action) log(state, action, state.error);
  } finally {
    busy.delete(folder);
    if (find(name, root)?.repo === repo) checkpoint();
  }
  return view();
}
