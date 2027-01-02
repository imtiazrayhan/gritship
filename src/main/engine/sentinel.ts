import crypto from 'node:crypto';
import path from 'node:path';
import { initiativeOf } from '../../shared/initiative';
import { criteriaOf } from '../../shared/verification';
import {
  few,
  judgedByGitHub,
  passedScripts,
  publication,
  repairsCheck,
} from '../../shared/repairs';
import type { Step, Task, Worker } from '../../shared/board';
import type { Request, Sentinel, Verdict } from '../../shared/sentinel';
import { foreign, strangersIn } from '../../shared/strangers';
import { isRecord } from './ask';
import {
  checkedBase,
  followed,
  forged,
  known as board,
  mending,
  rechecked,
  relinked,
  retired,
} from './board';
import { apart, stillHeld } from './diffGate';
import { focusedSteps } from './check';
import { supported } from './criteria';
import { halted, withScope } from './exec';
import {
  atWork,
  branchOf,
  checkPull,
  checkRepair,
  clear,
  incompleteCorrection,
  prepareTestFix,
  publishTestFix,
  repairPull,
  testAddition,
  verifiedCorrection,
} from './forge';
import { jobs } from './jobs';
import { followMove, shown } from './moved';
import { find, short } from './profile';
import { projectsRoot } from './project';
import { READ } from './reading';
import { missingRegression, passing, regressionHold } from './regression';
import { fine, effective as release } from './release';
import { excerpts } from './sentinelContext';
import {
  blockedByCheck,
  due,
  entry,
  fromGitHub,
  leftToGitHub,
  linked,
  mayRepair,
  preview,
  repairKey,
  sharedChecks,
  unattended,
  unneeded,
  unread,
} from './sentinelGate';
import { github, incompleteDiff, Moved, numbered, oid, type Remote } from './sentinelGit';
import {
  addsAssertions,
  matchingRepair,
  ownPull,
  publishedAssets,
  recover,
  verifiableHolds,
  verifyAssets,
  verifyRepair,
  verifyRoutine,
  verifyWritten,
} from './sentinelRecovery';
import { autonomyOf } from './autonomy';
import { fallback, policy, savePolicy, useLocalChecks } from './sentinelPolicy';
import { review } from './sentinelReview';
import { settingsRepair } from './sentinelSettings';
import {
  confirmedCorrection,
  load,
  log,
  matches,
  publishedTest,
  save,
  valid,
  type RecordOfPull,
} from './sentinelState';
import { stateOf } from './services';

const busy = new Map<string, string>();
export const operation = (folder: string) => busy.get(folder);
const reason = (err: unknown) =>
  short(err instanceof Error ? err.message : '') || 'Sentinel could not complete the request.';

/** The gate has to know which of the two requests a saved review answered. */
const marked = (verdict: Verdict, unattended: boolean): Verdict =>
  unattended ? { ...verdict, unattended } : verdict;

function locate(value: unknown, root: string) {
  const project = find(value, root);
  if (!project?.repo) throw new Error('Select a project with a GitHub repository.');
  return { name: project.name, folder: path.join(root, project.name), repo: project.repo };
}

export function known(value: unknown, root = projectsRoot): Sentinel {
  const { name, folder, repo } = locate(value, root);
  const settings = policy(folder);
  const info = { ...settings, github: stateOf(folder).github, busy: operation(folder) ?? null };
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

const withoutCi = 'Local checks and independent review passed without GitHub CI for task #';

/** Names the checks that count because GitHub ran them, as the end of a line in the history. After
 * failed CI a step can have been left out, so GitHub only `runs` the check then. */
function credit(steps: readonly Step[], taken: readonly string[], ran: 'ran' | 'runs' = 'ran') {
  const names = steps.filter((s) => judgedByGitHub(s, taken)).map((s) => s.name);
  if (!names.length) return '';
  return ` GitHub ${ran} the check${names.length > 1 ? 's' : ''} ${few(names)}, which this Mac cannot judge.`;
}

// Store neither the PR body nor the patch. A change in intent also invalidates a
// review, even if the commits are the same.
function current(remote: Remote, tasks: Task[], old?: RecordOfPull): RecordOfPull {
  const { body, state, tree, earlier, ...pr } = remote;
  if (state !== 'OPEN') throw new Error('This PR is no longer open. Refresh the list.');
  const task = linked(pr, tasks);
  const separate = !task && matchingRepair(remote, tasks, true);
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
        ...(separate
          ? [
              tree ?? earlier?.tree,
              ...(earlier ? [earlier.base] : []),
              separate.id,
              separate.added,
              separate.forged?.at,
            ]
          : []),
      ]),
    )
    .digest('hex');
  if (old && matches(old.pr, pr) && old.context === context && !pr.draft && !old.pr.draft)
    return { ...old, pr, ...(separate && { matchingTree: separate.id }) };
  // A fix can arrive outside the board. A change of base is a reason to run
  // fresh checks on the same branch, never evidence that the failure is gone.
  const sameHead =
    old && old.pr.head === pr.head && old.pr.branch === pr.branch && old.pr.target === pr.target;
  const pendingChecks = sameHead ? sharedChecks(old) : [];
  return {
    pr,
    context,
    ...(separate && { matchingTree: separate.id }),
    held: old?.held ?? false,
    attempts: old?.attempts ?? 0,
    ...(old?.ownerMerge && { ownerMerge: true as const }),
    ...(old?.resumedBase && { resumedBase: old.resumedBase }),
    ...(old?.told && { told: true as const }),
    ...(sameHead && old.stopped && { stopped: old.stopped }),
    // A new base leaves the worker's branch as it was. A change in intent is new
    // input for the worker, so it still goes on without the delay.
    ...(sameHead && old.context === context && old.retryAfter && { retryAfter: old.retryAfter }),
    ...(sameHead &&
      old.context === context &&
      old.nothingToFix && { nothingToFix: old.nothingToFix }),
    ...(sameHead && old.confirmedBase && { confirmedBase: old.confirmedBase }),
    ...(sameHead && old.publishedFix && { publishedFix: old.publishedFix }),
    ...(sameHead && old.pr.base !== pr.base && { baseChanged: true as const }),
    ...(pendingChecks.length && { pendingChecks }),
  };
}

interface Io {
  root: string;
  remote: ReturnType<typeof github>;
  publish: typeof publishTestFix;
  review: typeof review;
  prepare: typeof prepareTestFix;
  repair: typeof repairPull;
  recheck: typeof checkPull;
  checkRepair: typeof checkRepair;
  look: (url: string, revision?: (commit: string) => void) => Promise<boolean>;
  /** Supplied only by Helm. Re-read switches after each wait. */
  automatic: (worker?: Worker) => boolean;
  workerStarted: (folder: string, task: Task) => boolean;
  correcting: (worker: Worker) => void;
  /** Only the background scheduler can request a follow-up pass. */
  again: () => void;
  listed: () => void;
  baseline: (commit: string) => Promise<boolean | undefined>;
}

function requested(value: unknown): value is Request {
  return (
    isRecord(value) &&
    valid(value) &&
    (((value.action === 'inspectFix' || value.action === 'publishFix') && oid(value.tree)) ||
      ['review', 'merge', 'fix', 'hold', 'resume', 'recheck', 'update'].some(
        (action) => value.action === action,
      ))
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
  const remote = io.remote ?? github(repo, undefined, policy(folder).localChecks);
  const look = io.look ?? ((url, revision) => fine(url, undefined, undefined, revision));
  const mode = policy(folder).mode;
  const tasks = () => board(name, root).tasks;
  // Share evidence only within this pass. A new scan, changed PR or restart
  // must never inherit permission to merge from the saved review.
  const previews = new WeakMap<
    RecordOfPull,
    { tree: string; task: Task; review?: Verdict; patch?: string }
  >();
  const continuous = () => !!io.automatic && autonomyOf(folder)?.mode === 'full';
  const defer = (item: RecordOfPull) => {
    if (!continuous()) return;
    const minutes = Math.min(1440, 30 * 2 ** Math.min(6, Math.max(0, item.attempts - 1)));
    item.retryAfter = new Date(Date.now() + minutes * 60_000).toISOString();
  };
  let advanced = false;
  let previewFix: Sentinel['previewFix'];
  let stopped: number | undefined;
  let stale = false;
  let changedBase = false;
  let moved = false;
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
  const alone = (item: RecordOfPull) => unattended(folder, policy(folder), describe(item).managed);
  const retryLater = (item: RecordOfPull) => {
    if (!io.automatic || !mayRepair(folder, policy(folder), describe(item).managed)) return;
    item.interruptions = Math.min(7, (item.interruptions ?? 0) + 1);
    const minutes = Math.min(1440, 30 * 2 ** (item.interruptions - 1));
    item.retryAfter = new Date(Date.now() + minutes * 60_000).toISOString();
  };
  const resumed = (item: RecordOfPull) => {
    if (!item.interruptions) return;
    delete item.interruptions;
    delete item.retryAfter;
  };
  const replace = (item: RecordOfPull) => {
    const at = state.pulls.findIndex((x) => x.pr.number === item.pr.number);
    if (at < 0) throw new Error('Refresh to find this pull request.');
    state.pulls[at] = item;
    checkpoint();
  };

  // A push may have reached GitHub just before a timeout or a restart. Only the
  // exact commit recorded before that write can replace the last publication.
  function reconcile(rows: Remote[]) {
    const all = tasks();
    let changed = false;
    for (const task of all) {
      const made = task.forged;
      if (!made?.ok || !made.repair?.sending || atWork(folder, task.id)) continue;
      const { repair, ...candidate } = made;
      const { published, sending, taken, tested } = repair;
      if (!published.opened?.ok || !published.pushed?.ok || !sending) continue;
      const { number, routed } = published.opened;
      const pr = rows.find((p) => p.number === number);
      if (
        !pr ||
        pr.fork ||
        !pr.main ||
        pr.state !== 'OPEN' ||
        pr.branch !== branchOf(task.id) ||
        pr.branch !== published.branch ||
        pr.target !== published.pushed.base ||
        pr.head !== sending ||
        pr.head === published.pushed.commit ||
        repo !== repair.repo ||
        task.added !== repair.added ||
        (made.pushed && made.pushed.commit !== sending) ||
        made.released ||
        made.cleared ||
        !made.checks?.ran ||
        // Only full autonomy pushes one that changes the database. The record keeps that hold, so
        // this PR waits for the owner in every mode.
        !verifiedCorrection(task, taken, true)
      )
        continue;
      const at = made.pushed?.at ?? new Date().toISOString();
      const saved = forged(
        name,
        task.id,
        {
          ...candidate,
          pushed: { ok: true, at, commit: sending, base: pr.target },
          opened: {
            ok: true,
            at,
            number,
            ...(routed === published.pushed.commit && { routed: sending }),
            ...(!routed && repair.existing && { existing: sending }),
          },
          checks: tested
            ? { ...made.checks, against: { head: sending, base: tested } }
            : made.checks,
        },
        '',
        root,
      );
      if (!saved.ok)
        throw new Error('Could not record the confirmed correction on task #' + task.id + '.');
      log(state, pr, confirmedCorrection);
      changed = true;
    }
    return changed ? tasks() : all;
  }

  async function read(
    item: RecordOfPull,
    pr: Remote,
    scheduled = false,
    published?: ReadonlyMap<string, string>,
  ) {
    check();
    const retryingRead = !!item.problem;
    busy.set(folder, 'Reviewing #' + pr.number);
    delete item.review;
    delete item.problem;
    delete item.behindOnly;
    delete item.behind;
    delete item.sensitive;
    delete item.unverifiedRepair;
    delete item.revalidated;
    delete item.reviewedChecks;
    delete item.verifiedRepair;
    delete item.proposal;
    checkpoint();
    try {
      const enabled = mode === 'autonomous' && policy(folder).repairForReview;
      const separate = enabled && !item.publishedFix && matchingRepair(pr, tasks());
      let pins = published;
      if (!pins && separate) pins = await verifyAssets(folder, repo, pr, separate);
      if (!pins && enabled && item.publishedFix)
        pins = await publishedAssets(folder, repo, pr, tasks(), item.publishedFix);
      if (!pins && enabled && !item.publishedFix && pr.earlier && policy(folder).finishVerified) {
        // Check binaries against their original parent without granting push access.
        const original = { ...pr, ...pr.earlier };
        const match = matchingRepair(original, tasks());
        if (match) pins = await verifyAssets(folder, repo, original, match);
      }
      const own = pins ? undefined : linked(pr, tasks());
      // Another PR can land first. The files are proven against the original parent then.
      const written = own && (await verifyWritten(folder, repo, { ...pr, ...pr.earlier }, own));
      check();
      const diff = pins
        ? await remote.diff(pr, pins)
        : written
          ? await remote.diff(pr, undefined, undefined, written)
          : await remote.diff(pr);
      check();
      if (
        pins &&
        separate &&
        policy(folder).repairForReview &&
        matchingRepair(pr, tasks())?.id === separate.id
      ) {
        item.verifiedRepair = separate.id;
        log(
          state,
          pr,
          'Matched the full reviewed tree of task #' +
            separate.id +
            ' and verified ' +
            pins.size +
            ' approved files and their license.' +
            (policy(folder).finishVerified ? '' : ' Owner review required.'),
        );
      }
      // On a busy branch most PRs trail the tip. Collect evidence before using
      // a review slot so the reviewer can assess the current merge in one pass.
      if (
        scheduled &&
        diff.behindOnly &&
        ((pr.merge === 'clean' && pr.ci === 'passed') || useLocalChecks(pr, policy(folder))) &&
        pr.method === 'merge'
      ) {
        const now = describe(item);
        const next = now.managed && !now.rechecked && candidate(item, true);
        if (next && !next.focused && due(item, next, continuous())) {
          await retry(item, true);
          check();
          item = state.pulls.find((x) => x.pr.number === pr.number)!;
          busy.set(folder, 'Reviewing #' + pr.number);
        }
      }
      const all = tasks();
      const task = linked(pr, all);
      const focused =
        task && (item.focused === 'passed' || item.focused === 'reviewed')
          ? focusedSteps(task.done)
          : undefined;
      const context =
        task && describe(item).managed ? await excerpts(folder, pr, task, diff.patch) : '';
      check();
      const lone = alone(item);
      const result = marked(
        await (io.review ?? review)(
          folder,
          pr,
          diff.patch,
          task && { ...task, initiative: initiativeOf(all, task.id) },
          focused,
          context,
          undefined,
          undefined,
          lone,
          !!written,
        ),
        lone,
      );
      check();
      const owner = result.owner || !!result.criteria?.some((row) => row.status === 'uncertain');
      const preview = previews.get(item);
      if (preview && !focused && JSON.stringify(preview.task) === JSON.stringify(task)) {
        preview.review = result;
        preview.patch = diff.patch;
      }
      if (retryingRead || !item.retried) resumed(item);
      // Nobody can read these files. Only full autonomy does without the look of the owner.
      const unseen = !!written && !lone;
      item.review = { ...result, owner: owner || diff.owner || !!pins || unseen };
      if (focused) item.focused = 'reviewed';
      if ((diff.owner && !diff.behindOnly) || unseen) item.sensitive = true;
      const proof = task && publication(task)?.checks;
      if (proof && proof.ran && proof.against?.head === pr.head && proof.against.base === pr.base)
        item.reviewedChecks = proof.at;
      if (diff.behindOnly && !owner && !unseen) item.behindOnly = true;
      if (diff.behind) item.behind = true;
      const verdict = item.behindOnly ? describe(item).review! : item.review;
      const next = scheduled && verdict.owner && !item.sensitive && candidate(item);
      log(
        state,
        pr,
        describe(item).next === 'verify'
          ? preview?.review
            ? 'Sentinel will verify the complete repair against the new checks and review.'
            : 'Sentinel will check the complete repair and get a fresh review.'
          : next && due(item, next, continuous())
            ? 'Sentinel is checking the proposed merge before asking for review.'
            : (alone(item) ? verdict.decision : verdict.owner)
              ? 'Owner review needed.'
              : result.findings.length
                ? 'Changes requested by Sentinel.'
                : 'Reviewed by Sentinel.',
        undefined,
        verdict,
      );
      advanced = true;
    } catch (error) {
      if (!state.pulls.includes(item)) throw error;
      defer(item);
      item.problem = reason(error);
      if (
        /timed? out|timeout|ETIMEDOUT|ECONNRESET|temporarily unavailable|could not confirm a review/i.test(
          item.problem,
        )
      )
        retryLater(item);
      else resumed(item);
      log(state, pr, item.problem);
    }
    checkpoint();
    return item;
  }

  async function fresh(old: RecordOfPull) {
    check();
    const pr = await remote.view(old.pr.number);
    check();
    const item = current(pr, tasks(), old);
    replace(item);
    if (!matches(pr, old.pr) || item.context !== old.context)
      throw new Error('The PR changed. Review the new revision first.');
    const preview = previews.get(old);
    if (preview) previews.set(item, preview);
    return { item, pr };
  }

  async function verified(old: RecordOfPull) {
    const { item, pr } = await fresh(old);
    const task = matchingRepair(pr, tasks());
    if (
      !task ||
      !pr.tree ||
      task.id !== item.verifiedRepair ||
      !item.review?.findings.length ||
      item.review.decision ||
      !policy(folder).repairForReview ||
      mode !== 'autonomous' ||
      item.held ||
      pr.branch === pr.target ||
      (pr.approval !== 'approved' && pr.approval !== 'none')
    )
      throw new Error('This PR is no longer eligible for a local test fix.');
    const pins = await verifyAssets(folder, repo, pr, task);
    check();
    if (!pins) {
      delete item.proposal;
      delete item.verifiedRepair;
      throw new Error('Could not verify the original repair and approved assets.');
    }
    return { item, pr, task, pins, original: pr.tree, findings: item.review.findings };
  }

  async function prepare(old: RecordOfPull) {
    busy.set(folder, 'Preparing a local test fix for #' + old.pr.number);
    const { item, pr, task, pins, original, findings } = await verified(old);
    const allowed = () =>
      active('forge') &&
      !!policy(folder).repairForReview &&
      matchingRepair(pr, tasks())?.id === task.id;
    if (!allowed() || describe(item).next !== 'prepare') return;
    io.correcting?.('forge');
    item.attempts++;
    item.ownerMerge = true;
    log(state, pr, 'Preparing a local test fix for task #' + task.id + '.');
    checkpoint();
    advanced = true;
    const change = await (io.prepare ?? prepareTestFix)(
      name,
      task,
      pr.base,
      original,
      findings,
      allowed,
      { root },
    );
    if (!change || !allowed()) {
      log(state, pr, 'Could not verify a test-only correction. The branch is unchanged.');
      return;
    }
    const diff = await remote.diff(pr, pins);
    if (!allowed() || diff.patch.length + change.patch.length > READ) {
      log(state, pr, 'Could not review the complete test fix. The branch is unchanged.');
      return;
    }
    busy.set(folder, 'Reviewing the tested fix for #' + pr.number);
    const result = await (io.review ?? review)(
      folder,
      pr,
      diff.patch,
      undefined,
      undefined,
      undefined,
      { patch: change.patch, findings },
    );
    if (!allowed() || result.findings.length || result.decision) {
      log(state, pr, 'The local test fix did not clear review. The branch is unchanged.');
      return;
    }
    const latest = await verified(item);
    if (!allowed()) return;
    latest.item.proposal = {
      tree: change.tree,
      file: change.file,
      ...(result.owner && { manual: 'review' as const }),
    };
    log(
      state,
      pr,
      result.owner
        ? 'A local test fix passed checks. The reviewer requested your approval to publish.'
        : describe(latest.item).next === 'publish'
          ? 'A test fix passed checks and a fresh review. Sentinel will verify the branch before publishing.'
          : 'A local test fix passed checks and a fresh review. You can review and publish it.',
    );
  }

  // Both paths use the tested tree, never a caller-supplied path or destination.
  async function proposal(old: RecordOfPull, tree: string, publish: boolean) {
    const invalid = () => new Error('The tested fix is no longer available. Refresh this PR.');
    const automatic = !!io.automatic;
    if (
      describe(old).proposal?.tree !== tree ||
      (automatic && (!publish || describe(old).next !== 'publish'))
    )
      throw invalid();
    const { item, pr, task, pins, original } = await verified(old);
    const change = await testAddition(folder, task, original, tree);
    check();
    if (!change || describe(item).proposal?.file !== change.file) {
      if (!automatic) throw invalid();
      delete item.proposal;
      log(state, pr, 'The saved test fix could not be verified. The branch is unchanged.');
      checkpoint();
      return;
    }
    if (!publish) {
      previewFix = { number: pr.number, tree, patch: change.patch };
      return;
    }
    if (automatic && !addsAssertions(change.patch)) {
      item.proposal!.manual = 'review';
      log(state, pr, 'The test change needs your review before publication.');
      checkpoint();
      return;
    }
    const latest = await fresh(item);
    const allowed = () =>
      active(automatic ? 'forge' : undefined) &&
      !!policy(folder).repairForReview &&
      (!automatic || !!policy(folder).finishRepairs) &&
      matchingRepair(latest.pr, tasks())?.id === task.id &&
      !atWork(folder, task.id);
    const next = describe(latest.item);
    if (next.proposal?.tree !== tree || !allowed() || (automatic && next.next !== 'publish'))
      throw invalid();
    if (automatic) {
      // A crash or lost response must never cause a second unattended push.
      latest.item.proposal!.manual = 'attempted';
      log(
        state,
        pr,
        policy(folder).finishVerified
          ? 'Sentinel is publishing a verified test addition. The whole PR still needs checks and review.'
          : 'Sentinel is publishing a verified test addition. You decide whether to merge.',
      );
      checkpoint();
    }
    const commit = await (io.publish ?? publishTestFix)(folder, repo, latest.pr, tree, allowed);
    delete latest.item.proposal;
    checkpoint();
    log(state, pr, (automatic ? 'Sentinel' : 'You') + publishedTest);
    advanced = true;
    const updated = await remote.view(pr.number);
    const after = current(updated, tasks(), latest.item);
    replace(after);
    if (
      updated.head !== commit ||
      updated.base !== pr.base ||
      updated.target !== pr.target ||
      updated.branch !== pr.branch ||
      updated.fork ||
      !updated.main ||
      updated.draft
    )
      throw invalid();
    after.publishedFix = { parent: pr.head, base: pr.base };
    await read(after, updated, false, pins);
  }

  // Never persist a new merge grant. Checks and the independent verdict belong
  // to this turn alone, with a final remote read after the checks and review.
  async function finishVerified(old: RecordOfPull) {
    const { item, pr } = await fresh(old);
    const live = release(folder);
    if (!io.automatic || !live.url || describe(item).next !== 'verify') return;
    const localChecks = useLocalChecks(pr, policy(folder));
    const lone = alone(item);
    const all = tasks();
    const routed = linked(pr, all);
    const prove = async () => {
      const current = tasks();
      const own = linked(pr, current);
      if (!!own !== !!routed) return;
      const opened = own && publication(own)?.opened;
      // Activity can establish who pushed an older PR. Require the original
      // assignment, private refs and reviewed tree again before trusting it.
      if (
        item.recovered ||
        (own &&
          opened?.ok &&
          !opened.routed &&
          !opened.existing &&
          verifiableHolds(own, pr.base, lone))
      ) {
        const proof =
          own &&
          io.workerStarted?.(folder, own) &&
          (await recover(folder, repo, item, own, state.history));
        if (
          !proof ||
          proof === 'obsolete' ||
          (item.recovered && proof.tree !== item.recovered.tree)
        )
          return;
        return verifyRepair(folder, repo, pr, { ...item, recovered: proof }, current, own, lone);
      }
      return verifyRepair(folder, repo, pr, item, current, own, lone);
    };
    const stop = (why: string) => {
      item.ownerMerge = true;
      item.unverifiedRepair = true;
      item.revalidated =
        routed?.defect && routed.forged?.ok && routed.forged.regression ? 'regression' : true;
      log(state, pr, why);
      advanced = true;
      checkpoint();
    };
    busy.set(folder, 'Verifying the complete repair for #' + pr.number);
    const proof = await prove();
    if (!proof)
      return stop(
        !lone && routed && settingsRepair(routed, pr.base)
          ? 'Could not prove that this repair only changes worker limits or adds build prerequisites. Review the PR and check settings.'
          : 'Could not match the complete PR to the reviewed repair. Owner review needed.',
      );
    const { task, tree, steps, coverage, blobs, pins, written } = proof;
    const worker = (task.forged?.ok && task.forged.worker) || 'forge';
    const allowed = () =>
      active(worker) &&
      policy(folder).finishVerified === true &&
      release(folder).url === live.url &&
      alone(item) === lone &&
      describe(item).next === 'verify' &&
      JSON.stringify(tasks().find((t) => t.id === task.id)) === JSON.stringify(task);
    if (!allowed()) return;
    const diff = await remote.diff(pr, pins, blobs, written);
    if (!allowed()) return;
    if ((diff.owner && !(proof.moved && diff.behindOnly)) || (written && !lone))
      return stop('The complete repair needs owner review before merging.');
    const preview = previews.get(old);
    if (preview && (preview.tree !== tree || JSON.stringify(preview.task) !== JSON.stringify(task)))
      return stop('The proposed merge changed during verification.');
    busy.set(folder, 'Running checks for #' + pr.number);
    const checks =
      preview && task.forged?.ok
        ? task.forged.checks
        : await (io.checkRepair ?? checkRepair)(name, task, pr.base, tree, allowed, {
            root,
          });
    if (!allowed()) return;
    const failed = checks?.ran && checks.steps.filter((s) => !s.ok || s.empty).map((s) => s.name);
    if (
      !passedScripts(checks, [
        ...steps,
        ...(coverage || localChecks ? ['test'] : []),
        ...focusedSteps(task.done),
        ...(task.repairs ? [task.repairs.script] : []),
      ])
    ) {
      return stop(
        failed && failed.length
          ? 'The complete repair failed ' +
              failed.join(', ') +
              '. Review the checks before merging.'
          : 'Fresh checks were incomplete for the repair. Review the checks before merging.',
      );
    }
    busy.set(folder, 'Reviewing the verified repair for #' + pr.number);
    const reviewed =
      !proof.settings &&
      preview?.patch === diff.patch &&
      !pins?.size &&
      !!preview.review?.unattended === lone
        ? preview.review
        : undefined;
    const context = reviewed ? '' : await excerpts(folder, pr, task, diff.patch);
    if (!allowed()) return;
    const verdict =
      reviewed ??
      marked(
        await (io.review ?? review)(
          folder,
          pr,
          diff.patch,
          { ...task, initiative: initiativeOf(all, task.id) },
          undefined,
          context,
          undefined,
          {
            steps: checks.steps.map((s) => s.name),
            assets: pins?.size ?? 0,
            coverage,
            ...(proof.settings && { settings: proof.settings }),
            ...(proof.regression &&
              passing(checks)?.regressions?.includes(proof.regression) && {
                regression: proof.regression,
              }),
          },
          lone,
          !!written,
        ),
        lone,
      );
    if (!allowed()) return;
    const approved =
      !verdict.owner &&
      !verdict.decision &&
      !verdict.findings.length &&
      (!coverage || verdict.coveragePreserved === true) &&
      (!criteriaOf(task).length || !!verdict.criteria) &&
      supported(task, verdict.criteria);
    if (!approved) {
      item.review = { ...verdict, owner: true };
      log(
        state,
        pr,
        'Independent review did not clear the complete repair.',
        undefined,
        item.review,
      );
      return stop('Review the remaining findings or uncertainty before merging.');
    }
    if (!(await look(live.url)))
      throw new Error('The live page did not answer. Automatic merge paused.');
    if (!allowed()) return;
    const latest = await prove();
    if (!allowed()) return;
    if (!latest || latest.task.id !== task.id || latest.tree !== tree)
      return stop('The saved repair changed during review. Automatic merge stopped.');
    const final = await fresh(item);
    if (
      !allowed() ||
      describe(final.item).next !== 'verify' ||
      final.pr.method !== pr.method ||
      final.pr.ciUnavailable !== pr.ciUnavailable
    )
      return;
    log(
      state,
      pr,
      (localChecks
        ? withoutCi
        : 'Fresh checks and independent review passed for the complete repair on task #') +
        task.id +
        '.',
      undefined,
      verdict,
    );
    return merge(final.item, final.pr, 'Sentinel');
  }

  async function perform(old: RecordOfPull, kind: 'merge' | 'fix' | 'review' | 'update') {
    const automatic = !!io.automatic;
    const origin = automatic ? 'Sentinel' : 'You';
    busy.set(folder, `Checking #${old.pr.number}`);
    if (kind !== 'review' && mode !== 'assisted' && mode !== 'autonomous')
      throw new Error('Review only mode cannot merge or request corrections.');
    const before = release(folder);
    const { requirePull: routing, repairForReview } = policy(folder);
    if (
      automatic &&
      kind === 'merge' &&
      (before.url ? !(await look(before.url)) : !fallback(folder))
    )
      throw new Error('The live page did not answer. Automatic merge paused.');
    // Leave the owner restriction intact. Verify the exact local publication
    // before the final GitHub read, then evaluate the live grant once more.
    const restricted = (one: RecordOfPull) =>
      automatic && kind === 'merge' && one.ownerMerge && !alone(one);
    const finishing = restricted(old);
    const checked = finishing && linked(old.pr, tasks());
    if (finishing) {
      if (!checked || describe(old).next !== 'merge') return;
      if (!(await verifyRoutine(folder, repo, old, checked))) {
        old.unverifiedRepair = true;
        log(state, old.pr, 'Could not verify a low-risk repair. Owner review needed.');
        checkpoint();
        return;
      }
    }
    const { item, pr } = await fresh(old);
    if (pr.draft || item.held) throw new Error('Resume the PR or mark it ready before continuing.');
    if (kind === 'review') {
      await read(item, pr);
      return;
    }
    const now = describe(item);
    const task = now.task;
    const repairs = mayRepair(folder, policy(folder), now.managed);
    // The owner can also leave full autonomy during the reads above.
    if (
      finishing
        ? now.next !== 'merge' || JSON.stringify(checked) !== JSON.stringify(linked(pr, tasks()))
        : restricted(item)
    )
      return;
    if (
      automatic &&
      (mode !== 'autonomous' ||
        (kind === 'merge' ? now.manual.length : !now.automaticFix) ||
        before.url !== release(folder).url ||
        !active(task?.worker))
    )
      return;
    // The checks of this Mac stand in for CI only while GitHub says the same about it.
    if (automatic && kind === 'merge' && pr.ciUnavailable !== old.pr.ciUnavailable && alone(item))
      return;
    if (kind === 'fix' || kind === 'update') {
      const update = kind === 'update';
      if (!(update ? now.canUpdate : now.canFix) || !task || !item.review)
        throw new Error('This change cannot be corrected automatically.');
      const linkedTask = linked(pr, tasks());
      const pending = linkedTask?.forged?.ok && linkedTask.forged.repair;
      // A staged correction already has its own expected tree and base. Forge
      // checks those against the local files before touching the worktree.
      if (automatic && item.recovered && !pending) {
        const proof =
          linkedTask &&
          io.workerStarted?.(folder, linkedTask) &&
          (await recover(folder, repo, item, linkedTask, state.history));
        check();
        if (!proof || proof === 'obsolete' || proof.tree !== item.recovered.tree) {
          delete item.recovered;
          log(
            state,
            pr,
            'The original worker push could no longer be verified. Automatic repair stopped.',
          );
          return;
        }
        if (!describe(item).automaticFix || !active(task.worker)) return;
      }
      const original = linkedTask && publication(linkedTask);
      const regression = original?.held?.some(regressionHold);
      const checks = original?.checks;
      const forReview =
        automatic && repairs && (item.sensitive || (item.review.owner && !item.behindOnly));
      const resume = automatic && now.resuming;
      // GitHub judges these on the head that the edit replaces, and on the new head as well.
      const taken = linkedTask && now.managed ? leftToGitHub(pr, linkedTask, tasks()) : [];
      const last = linkedTask?.forged?.ok && linkedTask.forged.checks;
      const credited =
        last && last.ran ? credit(last.steps, taken, pr.ci === 'failed' ? 'runs' : 'ran') : '';
      const recovery =
        automatic && repairForReview && item.attempts === 2 && !continuous() && !resume;
      const integrate =
        !update &&
        pr.merge !== 'conflicts' &&
        (forReview ||
          pending ||
          item.failure ||
          regression ||
          item.baseChanged ||
          (checks && checks.ran && (checks.against || checks.steps.some((s) => s.alone))));
      // Persist the merge restriction before the worker can push. A new head,
      // a green review or a lost response must not turn this into a release grant.
      if (forReview) item.ownerMerge = true;
      busy.set(folder, 'Requesting changes on #' + pr.number);
      if (resume) item.resumedBase = pr.base;
      item.attempts++;
      delete item.stopped;
      defer(item);
      io.correcting?.(task.worker);
      log(
        state,
        pr,
        (resume
          ? credited
            ? 'Retrying the correction.'
            : 'The shared checks passed. Retrying the correction on the repaired base.'
          : update
            ? origin +
              (item.nothingToFix
                ? ' requested an update from the default branch.'
                : ' requested an update to the repaired base.')
            : origin +
              ' requested a correction from ' +
              (task.worker === 'forge' ? 'Forge.' : 'Beacon.')) + credited,
      );
      checkpoint();
      const [line] = state.history;
      let nobody: string | undefined;
      // The worker cannot ask GitHub. What a check printed is for this job alone and never saved.
      const ci = !update && pr.ci === 'failed' && !pr.ciUnavailable ? await remote.failed(pr) : [];
      const result = await (io.repair ?? repairPull)(
        name,
        task.id,
        {
          head: pr.head,
          ...(now.managed === 'existing' && { existing: true as const }),
          ...(taken.length && { taken }),
          // Only the worker finds out whether anything is left to ask an AI.
          unasked: (why) => {
            nobody = why;
            if (!why) busy.set(folder, 'Continuing the correction of #' + pr.number);
            if (!line || (resume && !why)) return;
            line.what =
              why ??
              origin +
                (automatic ? ' continues' : ' continued') +
                ' the finished correction that waited on this Mac.' +
                credited;
            checkpoint();
          },
          verify: async (used) => {
            if (!active(task.worker)) return false;
            const latest = await remote.view(pr.number);
            if (
              latest.state !== 'OPEN' ||
              latest.draft ||
              !latest.main ||
              latest.fork ||
              latest.approval === 'changes' ||
              latest.approval === 'unknown' ||
              !matches(pr, latest) ||
              latest.branch !== pr.branch
            )
              return false;
            const all = tasks();
            const bound = linked(latest, all);
            return (
              bound?.id === task.id &&
              bound.added === linkedTask?.added &&
              current(latest, all).context === item.context &&
              used.every((name) => leftToGitHub(latest, bound, all).includes(name))
            );
          },
          ...(pr.merge === 'conflicts' && { base: pr.base }),
          ...(update && { base: pr.base, update: true as const }),
          ...(integrate && { base: pr.base, integrate: true as const }),
          ...(ci.length && { ci }),
          found: update
            ? []
            : [
                ...(resume && !credited
                  ? [
                      'The shared checks have passed on the current base. Reconcile this PR with that fix, keeping the original intent and all tests.',
                    ]
                  : []),
                ...(recovery
                  ? [
                      'Two earlier attempts left an incomplete correction. Start from the current files, check every finding, resolve all conflict markers and check changed lines for whitespace errors. Preserve both intended behaviors and all tests. Report a decision only if the requirements conflict.',
                    ]
                  : []),
                ...(pr.merge === 'conflicts'
                  ? [
                      'Resolve the text conflict, keeping the current default branch changes and the intended behavior of this task.',
                    ]
                  : []),
                ...(pr.ci === 'failed' && !pr.ciUnavailable
                  ? [
                      'GitHub CI failed for this revision. Fix only a cause you can verify in this change. Do not weaken checks. If the cause is unclear, report the blocker.',
                    ]
                  : []),
                ...(item.failure && !item.failure.shared
                  ? [
                      'The ' +
                        item.failure.script +
                        ' check fails on the proposed merge and passes on the default branch. Reproduce and fix the cause in this change. Preserve the checks.',
                    ]
                  : []),
                ...(item.failure?.shared &&
                repairsCheck(linkedTask, item.failure.script, pr.base, tasks())
                  ? [
                      'This repair still fails the ' +
                        item.failure.script +
                        ' check on the proposed merge. Fix the underlying cause on the current base. Preserve every check and its dependencies.',
                    ]
                  : []),
                ...(regression
                  ? [
                      'Repair the standalone regression test for this task. It must demonstrate the original defect with an isolated assertion failure on the unchanged base, then pass on the fix. Do not weaken existing tests.',
                    ]
                  : []),
                // A conflict leaves no merge to check. Only GritShip can supply the missing
                // run, and only once the conflict is resolved. A finding that the worker
                // cannot close would discard the resolution as unfinished.
                ...(item.review.criteria ?? [])
                  .filter(
                    (row) =>
                      row.status === 'uncertain' &&
                      pr.merge !== 'conflicts' &&
                      (item.attempts <= 2 || !alone(item) || unread(linkedTask!, true)),
                  )
                  .map(
                    (row) =>
                      'Supply a focused test or a verifiable fix for this requirement. If it needs a product decision, report the blocker. Do not weaken checks. Requirement: ' +
                      row.criterion +
                      ' Evidence gap: ' +
                      row.evidence,
                  ),
                ...item.review.findings,
              ],
          allowed: () => {
            if (!active(task.worker)) return false;
            const permitted = tasks().find((t) => t.id === task.id);
            if (
              !permitted?.auto ||
              permitted.added !== linkedTask?.added ||
              permitted.closed ||
              foreign(permitted) ||
              permitted.approval
            )
              return false;
            if (!automatic) return true;
            const current = release(folder);
            const settings = policy(folder);
            return (
              settings.requirePull === routing &&
              settings.repairForReview === repairForReview &&
              // The permission ends with full autonomy if nothing else gave it.
              (!repairs || mayRepair(folder, settings, now.managed)) &&
              current.on === before.on &&
              current.url === before.url &&
              current.script === before.script
            );
          },
        },
        { root, ...(recovery && { recovery: true }) },
      );
      const changed = result.ok && result.board.tasks.find((t) => t.id === task.id)?.forged;
      if (!changed || !changed.ok || !changed.pushed?.ok || changed.pushed.commit === pr.head) {
        const failed =
          changed &&
          changed.ok &&
          changed.repair &&
          changed.checks?.ran &&
          changed.checks.steps.filter((s) => !s.ok && !judgedByGitHub(s, taken)).map((s) => s.name);
        const why =
          nobody ??
          (failed && failed.length
            ? 'The local correction for task #' +
              task.id +
              ' did not pass ' +
              failed.join(', ') +
              '. The published PR is unchanged.'
            : result.ok
              ? changed &&
                changed.ok &&
                changed.unrevised?.stop === 'failed' &&
                changed.unrevised.detail === incompleteCorrection
                ? 'Correction incomplete on task #' + task.id + '. The published PR is unchanged.'
                : 'No new revision was confirmed for task #' + task.id + '.'
              : 'Correction could not start. ' + (result.detail ?? result.why));
        if (!automatic) throw new Error(why);
        check();
        if (!result.ok && result.why === 'busy' && repairs) {
          // A competing job won the slot. No worker began a correction.
          item.attempts--;
          if (resume) delete item.resumedBase;
          retryLater(item);
        } else resumed(item);
        // Asking again would get the same answer. A limit of the AI or a failed run is none.
        const stop = changed && changed.ok && !changed.repair && changed.unrevised?.stop;
        if (now.ciOnly && !update && (stop === 'same' || stop === 'blocked') && alone(item))
          item.nothingToFix = pr.head;
        item.stopped = new Date().toISOString();
        stopped = pr.number;
        if (!nobody)
          log(
            state,
            pr,
            item.interruptions ? 'The worker is busy. Sentinel will retry automatically.' : why,
          );
        advanced = true;
        checkpoint();
        return;
      }
      check();
      let updated = await remote.view(pr.number);
      check();
      // GitHub can still return the previous commit immediately after a push.
      // Retry only the read. A different commit must go through reconciliation.
      const previous = () =>
        matches(updated, pr) &&
        updated.branch === pr.branch &&
        updated.state === 'OPEN' &&
        !updated.fork &&
        updated.main &&
        !updated.draft;
      if (previous()) {
        updated = await remote.view(pr.number);
        check();
        if (previous()) {
          log(
            state,
            pr,
            'Waiting for GitHub to show the corrected commit. Sentinel will check again.',
          );
          checkpoint();
          if (automatic) io.again?.();
          return;
        }
      }
      const next = current(updated, reconcile([updated]), item);
      replace(next);
      if (updated.head !== changed.pushed.commit || !linked(updated, tasks()))
        throw new Error('The corrected branch changed. Refresh to review it.');
      if (!updated.draft && !next.held) await read(next, updated);
      return;
    }
    if (!item.review || now.blockers.length)
      throw new Error(now.blockers[0] ?? 'Review this PR before merging.');
    if (task && useLocalChecks(pr, policy(folder))) log(state, pr, withoutCi + task.id + '.');
    return merge(item, pr, origin, finishing);
  }

  async function merge(item: RecordOfPull, pr: Remote, origin: string, finishing = false) {
    const linkedTask = linked(pr, tasks());
    const checks = linkedTask && publication(linkedTask)?.checks;
    const credited =
      linkedTask && checks?.ran ? credit(checks.steps, fromGitHub(pr, linkedTask, tasks())) : '';
    // A crash or lost response cannot repeat an unattended write. Leave the
    // hold in place until the PR disappears or the owner explicitly resumes it.
    item.held = true;
    busy.set(folder, 'Merging #' + pr.number);
    log(
      state,
      pr,
      finishing
        ? 'Sentinel verified a low-risk repair and requested a merge into ' + pr.target + '.'
        : origin + ' requested a merge into ' + pr.target + '.' + credited,
    );
    checkpoint();
    check();
    if (io.automatic) {
      const live = release(folder);
      if (!live.on || live.script || (!policy(folder).requirePull && !fallback(folder)))
        throw new Error('Release permission changed. Review this pull request before merging.');
    }
    const commit = await remote.merge(pr, pr.method);
    state.pulls = state.pulls.filter((x) => x.pr.number !== pr.number);
    log(state, pr, origin + ' merged into ' + pr.target + '.', commit);
    advanced = true;
    changedBase = true;
    checkpoint();
    await complete(pr, linkedTask, new Date().toISOString());
    return commit;
  }

  /** Only for a PR of GritShip that nobody needs any more. `open` holds the PRs that GitHub lists. */
  async function close(old: RecordOfPull, open: ReadonlySet<number>) {
    const { item, pr } = await fresh(old);
    const reason = unneeded(folder, item, policy(folder), tasks());
    if (!reason || (reason.by && !open.has(reason.by)) || describe(item).next !== 'close') return;
    busy.set(folder, 'Closing #' + pr.number);
    // Saved before each write, so a crash never repeats the comment and a failure waits its turn.
    item.attempts++;
    defer(item);
    const { told } = item;
    item.told = true;
    checkpoint();
    try {
      if (!told)
        await remote
          .comment(
            pr,
            reason.why +
              ' GritShip closes this pull request and keeps its branch. You can open it again.',
          )
          .catch((error: unknown) => {
            delete item.told;
            throw error;
          });
      check();
      await remote.close(pr);
    } catch {
      // The answer can be lost after GitHub closed the PR.
      const latest = await remote.view(pr.number).catch(() => null);
      if (latest?.state !== 'CLOSED') {
        log(state, pr, 'Could not close this PR. Sentinel will try again.');
        checkpoint();
        return;
      }
    }
    state.pulls = state.pulls.filter((x) => x.pr.number !== pr.number);
    log(state, pr, 'Sentinel closed this PR. ' + reason.why);
    checkpoint();
    await retire(pr);
    return true;
  }

  async function retire(pr: Remote) {
    const task = linked(pr, tasks());
    if (!task || atWork(folder, task.id)) return;
    if (!retired(name, task.id, pr, new Date().toISOString(), root).ok)
      throw new Error('Closed. The task changed and needs reconciliation.');
    await clear(name, root);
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

  function candidate(item: RecordOfPull, reviewing = false) {
    const next = preview(folder, item, tasks(), reviewing);
    return next && active(next.worker) ? next : undefined;
  }

  async function retry(old: RecordOfPull, reviewing = false) {
    const { item, pr } = await fresh(old);
    const start = candidate(item, reviewing);
    if (!start) throw new Error('This proposed merge is no longer eligible for a recheck.');
    if (io.automatic && !due(item, start, continuous() || !!item.interruptions)) return;
    busy.set(folder, 'Rechecking #' + pr.number);
    // Checkpoint before starting the sandbox. A failed run must not spin every round.
    if (start.focused) item.focused = 'attempted';
    else item.retried = start.key;
    defer(item);
    checkpoint();
    advanced = true;
    const result = await (io.recheck ?? checkPull)(
      name,
      start.id,
      pr.head,
      pr.base,
      () => active(start.worker),
      { root },
      start.focused,
      (pr.merge === 'clean' || useLocalChecks(pr, policy(folder))) && pr.method === 'merge',
      start.taken,
    );
    const failed = !start.focused && result?.ran ? result.failedOnMerge : undefined;
    const shared = !start.focused && result?.ran ? result.failedOnBase : undefined;
    const untested =
      result?.ran && !result.left.length && !result.steps.some((step) => step.name === 'test');
    const passed = passedScripts(result, start.required, start.taken);
    const latest = failed || shared || passed ? (await fresh(item)).item : item;
    const end = candidate(latest, reviewing);
    if (
      !end ||
      end.id !== start.id ||
      end.at !== start.at ||
      end.previous !== start.previous ||
      end.focused !== start.focused ||
      // GitHub can withdraw its pass meanwhile, for example with a new run.
      (passed && !passedScripts(result, end.required, end.taken))
    )
      throw new Error('The task changed during checks. The result was discarded.');
    if (!passed) {
      if (
        !result ||
        (!result.ran &&
          !result.marks &&
          (result.why === 'failed' || result.why === 'install') &&
          /timed? out|timeout|ETIMEDOUT|ECONNRESET|temporarily unavailable/i.test(
            result.detail ?? '',
          ))
      ) {
        retryLater(latest);
        if (latest.interruptions) {
          log(state, pr, 'The merge preview was interrupted. Sentinel will retry automatically.');
          checkpoint();
          return;
        }
      }
      resumed(latest);
      // A changed base gets a full attempt first. If it still fails, the next
      // round can collect independent evidence without lifting the shared hold.
      if (
        io.automatic &&
        latest.baseChanged &&
        !start.focused &&
        candidate({ ...latest, baseChanged: undefined })?.focused
      )
        delete latest.baseChanged;
      if (latest.failure?.shared && (shared || failed)) latest.pendingChecks = sharedChecks(latest);
      if (shared && !shared.ok) {
        latest.failure = { script: shared.name, shared: true };
        const current = linked(pr, tasks());
        const own = current?.repairs?.script === shared.name;
        if (
          io.automatic &&
          mode === 'autonomous' &&
          active('forge') &&
          describe(latest).managed &&
          current?.forged?.ok
        ) {
          if (!own) mending(name, shared.name, shared.out, current.forged.by, root);
          const repair = own
            ? current
            : tasks().find(
                (t) => !t.closed && !t.repairs?.replacedBy && t.repairs?.script === shared.name,
              );
          if (repair)
            checkedBase(
              name,
              repair,
              new Date().toISOString(),
              { commit: pr.base, step: shared },
              root,
            );
        }
        log(
          state,
          pr,
          repairsCheck(current, shared.name, pr.base, tasks())
            ? 'The proposed repair still fails the ' + shared.name + ' check.'
            : 'The ' +
                shared.name +
                ' check also failed on the default branch. Repair that check before retrying this PR.',
        );
      } else if (failed) {
        latest.failure = { script: failed, shared: false };
        log(
          state,
          pr,
          'The ' + failed + ' check failed on the proposed merge but passed on the default branch.',
        );
      } else if (untested && useLocalChecks(pr, policy(folder)) && alone(latest)) {
        // Another run gives the same answer until the project gets a test script.
        latest.retryAfter = new Date(Date.now() + 1440 * 60_000).toISOString();
        log(
          state,
          pr,
          'The checks of the proposed merge include no tests. Sentinel cannot merge this PR without GitHub CI.',
        );
      } else log(state, pr, 'Local recheck did not pass. The original checks still apply.');
      checkpoint();
      return;
    }
    resumed(latest);
    if (start.focused) {
      latest.focused = 'passed';
      log(state, pr, 'Focused tests passed. The base failure still blocks release.');
      return;
    }
    delete latest.focused;
    const { regression, samePatch, checkedTree, ...checks } = result;
    if (
      !rechecked(
        name,
        start.id,
        start.at,
        start.previous,
        { ...checks, against: { head: pr.head, base: pr.base, ...(samePatch && { samePatch }) } },
        apart(start.steps),
        root,
        regression,
      ).ok
    )
      throw new Error('The task changed during checks. The result was discarded.');
    delete latest.failure;
    delete latest.pendingChecks;
    const credited = credit(checks.steps, start.taken);
    if (missingRegression(linked(pr, tasks()))) {
      // Keep an inconclusive preview from scheduling itself again under its new timestamp.
      latest.retried = checks.at;
      log(state, pr, 'Local checks passed, but the regression test still needs proof.' + credited);
    } else {
      const task = linked(pr, tasks());
      if (task && samePatch && oid(checkedTree)) previews.set(latest, { tree: checkedTree, task });
      log(state, pr, 'Local checks passed on the proposed merge.' + credited);
      return latest;
    }
  }

  let reviews = 3;
  const landed = new Set<number>();
  async function scan(after?: string): Promise<void> {
    busy.set(folder, 'Checking GitHub');
    const unjudged = tasks().flatMap((task) => {
      const made = publication(task);
      // A local correction can have such a check although the published revision passed it.
      const steps = [made, task.forged].flatMap((one) =>
        one?.ok && one.checks?.ran ? one.checks.steps : [],
      );
      return !task.closed &&
        made?.opened?.ok &&
        !made.opened.end &&
        steps.some((s) => !s.ok && s.alone)
        ? [made.opened.number]
        : [];
    });
    const rows = await remote.list(new Set(unjudged));
    check();
    // Wait for GitHub to show the merge. Never keep writing on a stale or unexpected base.
    if (after && rows.some((pr) => landed.has(pr.number) || (pr.main && pr.base !== after))) {
      stale = true;
      return;
    }
    changedBase = false;
    let all = reconcile(rows);
    const prior = new Map(state.pulls.map((item) => [item.pr.number, item]));
    const absent = new Map(state.absent?.map((item) => [item.number, item]));
    state.pulls = rows.map((pr) => {
      const item = current(pr, all, prior.get(pr.number));
      const was = absent.get(pr.number);
      prior.delete(pr.number);
      absent.delete(pr.number);
      return was
        ? {
            ...item,
            held: was.held,
            attempts: was.attempts,
            ownerMerge: was.ownerMerge,
            resumedBase: was.resumedBase,
            told: was.told,
          }
        : item;
    });
    for (const { pr, held, attempts, ownerMerge, resumedBase, told } of prior.values())
      absent.set(pr.number, { number: pr.number, held, attempts, ownerMerge, resumedBase, told });
    state.absent = [...absent.values()];
    state.at = new Date().toISOString();
    checkpoint();
    const full = () => mode === 'autonomous' && autonomyOf(folder)?.mode === 'full';
    for (const [index, item] of state.pulls.entries()) {
      if (!full()) break;
      const pr = rows[index]!;
      const task = all.find((t) => branchOf(t.id) === pr.branch);
      if (!task || item.held || pr.draft || describe(item).managed) continue;
      const did = await ownPull(folder, repo, pr, task);
      check();
      if (!did || !full() || atWork(folder, task.id) || !relinked(name, task, did, root).ok)
        continue;
      all = tasks();
      // Outside full autonomy only the owner can merge a PR that lost its record, as before.
      state.pulls[index] = { ...current(pr, all, item), ownerMerge: true };
      log(
        state,
        pr,
        'Linked this PR to task #' + task.id + ' again. GritShip pushed exactly this commit.',
      );
      checkpoint();
    }
    if (
      io.automatic &&
      io.workerStarted &&
      mode === 'autonomous' &&
      policy(folder).repairForReview
    ) {
      for (const [index, item] of state.pulls.entries()) {
        const task = linked(item.pr, all);
        // Older versions lost the asset proof on the next scan. Retry a
        // partial read only once, and only after proving both commits.
        if (
          !task &&
          item.ownerMerge &&
          item.attempts &&
          !item.held &&
          !item.publishedFix &&
          !item.review &&
          (!item.problem || item.problem === incompleteDiff) &&
          active('forge')
        ) {
          const sent = state.history.find(
            (row) =>
              row.number === item.pr.number &&
              row.target === item.pr.target &&
              (row.what === 'Sentinel' + publishedTest || row.what === 'You' + publishedTest),
          );
          if (sent) {
            const receipt = { parent: sent.head, base: sent.base };
            if (await publishedAssets(folder, repo, rows[index]!, all, receipt)) {
              item.publishedFix = receipt;
              delete item.problem;
              log(
                state,
                item.pr,
                'Verified the original assets and the published test addition. Checking the PR again.',
              );
            }
            check();
          }
        }
        const made = task?.forged;
        if (
          !task ||
          !made?.ok ||
          !made.opened?.ok ||
          item.held ||
          item.pr.draft ||
          (!task.repairs &&
            (item.recovered ||
              made.opened.routed ||
              made.opened.existing ||
              entry(folder, item, policy(folder), all).managed)) ||
          !io.workerStarted(folder, task) ||
          !active(made.worker ?? 'forge')
        )
          continue;
        const proof = await recover(folder, repo, item, task, state.history);
        check();
        if (!policy(folder).repairForReview) break;
        if (
          !proof ||
          !active(made.worker ?? 'forge') ||
          JSON.stringify(linked(item.pr, tasks())) !== JSON.stringify(task)
        )
          continue;
        if (proof === 'obsolete') {
          if (
            task.repairs &&
            active('forge') &&
            mending(name, task.repairs.script, task.repairs.out, made.by, root, task)
          ) {
            all = tasks();
            log(
              state,
              item.pr,
              'A failing test was added after this repair. Queued a fresh repair for ' +
                task.repairs.script +
                '.',
            );
          }
        } else if (!item.recovered && !entry(folder, item, policy(folder), all).managed) {
          const { confirmedBase, ...recovered } = proof;
          item.recovered = recovered;
          if (confirmedBase) item.confirmedBase = confirmedBase;
          item.ownerMerge = true;
          if (
            !item.stopped &&
            made.unrevised?.stop === 'failed' &&
            made.unrevised.at >= made.opened.at
          )
            item.stopped = made.unrevised.at;
          delete item.review;
          delete item.reviewedChecks;
          delete item.problem;
          delete item.retried;
          delete item.behindOnly;
          log(
            state,
            item.pr,
            policy(folder).finishRepairs
              ? 'Verified the original worker push and reviewed files. Checking whether this repair qualifies for automatic merging.'
              : 'Verified the original worker push and reviewed files. Resuming repairs' +
                  (alone(item) ? '.' : ' with owner approval required to merge.'),
          );
        }
      }
      checkpoint();
    }
    // Count the whole queue before any merges in this batch shrink it.
    if (!after && io.automatic) io.listed?.();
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
        if (item.told) await retire(latest);
        if (item.held || item.attempts || item.ownerMerge) item.closed = true;
        else absent.delete(item.number);
      }
    }
    state.absent = [...absent.values()];
    checkpoint();
    const last = state.history.find((x) => x.commit);
    const live = release(folder);
    if (
      !after &&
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
    const settings = policy(folder);
    // A shared fix can land outside GritShip. Let one check on the new base
    // inform every dependent before running individual merge previews.
    const bases = new Set(rows.filter((p) => p.main).map((p) => p.base));
    const [target] = bases;
    if (
      io.automatic &&
      io.baseline &&
      settings.mode === 'autonomous' &&
      target &&
      bases.size === 1 &&
      all.some(
        (t) =>
          t.repairs?.base?.commit &&
          !t.closed &&
          !t.repairs.replacedBy &&
          t.repairs.base.commit !== target,
      ) &&
      active('forge')
    ) {
      busy.set(folder, 'Checking shared repairs on the new base');
      const checked = await io.baseline(target);
      check();
      if (checked) {
        io.again?.();
        return;
      }
      all = tasks();
    }
    const queue = state.pulls.map((item, i) => ({
      item,
      remote: rows[i]!,
      next: entry(folder, item, settings, all),
    }));
    if (io.automatic) {
      const open = new Set(rows.map((pr) => pr.number));
      let closed = false;
      for (const { item, next } of queue)
        if (next.next === 'close' && (await close(item, open))) closed = true;
      if (closed) {
        // The tasks behind the rest of this queue changed.
        io.again?.();
        return;
      }
      const affected = blockedByCheck(folder, all, state.pulls);
      const greenOnNewBase = -0.25;
      const rank = ({ item, next: now, remote }: (typeof queue)[number]) => {
        const { pr } = item;
        if (now.next === 'verify') return -Math.max(1, all.length);
        const task = linked(pr, all);
        if (!task && item.publishedFix && now.next === 'review') return -1;
        if (
          !task &&
          settings.repairForReview &&
          (now.next === 'review' || now.next === 'prepare' || now.next === 'publish')
        ) {
          const repair = matchingRepair(remote, all, !!settings.finishVerified)?.repairs;
          if (repair) return -Math.max(1, affected.get(repair.script)?.length ?? 0);
        }
        if (!task || !task.forged?.ok) return 9;
        if (!now.managed || !pr.main || item.held || pr.draft) return 8;
        const clean =
          ((pr.ci === 'passed' && pr.merge === 'clean') || useLocalChecks(pr, settings)) &&
          (pr.approval === 'approved' || pr.approval === 'none') &&
          pr.method;
        const checks = task.forged.checks;
        const failed = checks?.ran ? checks.steps.filter((s) => !s.ok) : [];
        const shared = failed.length && failed.every((s) => s.alone) && apart(failed);
        const recovery = missingRegression(task);
        const lone = unattended(folder, settings, now.managed);
        if (
          !(settings.finishVerified && verifiableHolds(task, pr.base, lone)) &&
          stillHeld(task.forged.held, lone && !strangersIn(task)).some(
            (h) => !(recovery && regressionHold(h)) && (h.stops !== 'release' || h.said !== shared),
          )
        )
          return 7;
        // A repair with a conflict may be the only way to unblock the queue.
        const dependencies = [...failed, ...sharedChecks(item).map((name) => ({ name }))];
        // A sibling can just have landed on the last passing base. Give the
        // next dependent a preview of the new commit, never the old result.
        const restored =
          dependencies.length &&
          (!failed.length || shared) &&
          (repairKey(pr, dependencies, checks?.at ?? task.forged.at, all) ||
            (item.baseChanged && preview(folder, item, all, true, task)?.broken === false));
        if (task.repairs && (!dependencies.length || restored)) {
          const count = affected.get(task.repairs.script)?.length ?? 0;
          if (
            now.next !== 'wait' &&
            now.next !== 'owner' &&
            (clean || (count && (now.next === 'review' || now.automaticFix)))
          )
            return -count;
        }
        if (clean && (restored || (now.rechecked && now.next === 'review'))) return -0.5;
        if (
          clean &&
          settings.finishVerified &&
          now.next === 'review' &&
          item.baseChanged &&
          checks?.ran &&
          checks.against?.head === pr.head &&
          passedScripts(checks, []) &&
          (item.attempts || checks.against.samePatch || task.repairs)
        )
          return greenOnNewBase;
        if (!now.manual.length && !now.blockers.length) return 0;
        if (now.rechecked || now.canUpdate || now.automaticFix) return 1;
        // Keep the small review budget available for work that can land this pass.
        if (pr.merge === 'conflicts' || (pr.ci === 'failed' && !clean)) return 5;
        if (!clean || failed.length) return 6;
        if (now.managed === 'routed') return 2;
        return initiativeOf(all, task.id) ? 3 : 4;
      };
      // Rotate unchanged heads behind unreviewed work when the base keeps moving.
      const order = new Map(
        queue.map((queued) => {
          const { item } = queued;
          const last = state.history.findIndex(
            (d) => d.number === item.pr.number && d.head === item.pr.head && d.review,
          );
          const priority = rank(queued);
          // A stop on an older base should not delay an unchanged green repair.
          const stopped = priority === greenOnNewBase ? '' : (item.stopped ?? '');
          return [
            item,
            { rank: priority, stopped, age: last === -1 ? state.history.length : last },
          ];
        }),
      );
      queue.sort(({ item: a }, { item: b }) => {
        const x = order.get(a)!,
          y = order.get(b)!;
        return (
          // Once due, a repair blocking several tasks gets the next turn.
          Math.min(-1, x.rank) - Math.min(-1, y.rank) ||
          x.stopped.localeCompare(y.stopped) ||
          x.rank - y.rank ||
          y.age - x.age ||
          a.pr.number - b.pr.number
        );
      });
    }
    // A merge invalidates all other reviews. Spend the remaining budget on the new base.
    for (const queued of queue) {
      let { item, next: now } = queued;
      if (now.next === 'review') {
        if (!reviews || (item.problem && !continuous() && !(io.automatic && now.retrying)))
          continue;
        item = await read(item, queued.remote, mode === 'autonomous' && !!io.automatic);
        reviews--;
        now = describe(item);
      }
      if (
        mode === 'autonomous' &&
        io.automatic &&
        item.review &&
        now.next !== 'owner' &&
        now.next !== 'wait'
      ) {
        check();
        if (now.next === 'publish' && now.proposal) {
          if (!reviews || !active('forge')) continue;
          busy.set(folder, 'Verifying the tested fix for #' + item.pr.number);
          await proposal(item, now.proposal.tree, true);
          return;
        }
        if (now.next === 'prepare') {
          if (!reviews || !active('forge')) continue;
          await prepare(item);
          return;
        }
        if ((!now.task && now.next !== 'verify') || !active(now.task?.worker ?? 'forge')) continue;
        if (now.next === 'recheck') {
          const verified = await retry(item);
          // Finish a freshly checked PR before another merge invalidates the preview.
          // Re-read the head, base and permissions, then require an independent review.
          if (
            !verified ||
            !now.managed ||
            !reviews ||
            !io.again ||
            !queue.some(
              (other) => other.item !== queued.item && other.next.managed && other.item.pr.main,
            )
          )
            return;
          const freshReview = await fresh(verified);
          if (describe(freshReview.item).next !== 'review' || !now.task || !active(now.task.worker))
            return;
          item = await read(freshReview.item, freshReview.pr, true);
          reviews--;
          now = describe(item);
        }
        if (now.next === 'fix' || now.next === 'update') {
          await perform(item, now.next);
          return;
        }
        if (now.next === 'merge' || now.next === 'verify') {
          if (now.next === 'verify' && !previews.get(item)?.review) {
            if (!reviews) continue;
            reviews--;
          }
          const commit =
            now.next === 'verify' ? await finishVerified(item) : await perform(item, 'merge');
          if (!commit) return;
          landed.add(item.pr.number);
          if (landed.size < 3 && reviews && state.pulls.length && active()) await scan(commit);
          return;
        }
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
      if (action.action === 'recheck') {
        if (mode !== 'assisted' && mode !== 'autonomous')
          throw new Error('Review only mode cannot run local checks.');
        return retry(item);
      }
      if (action.action === 'inspectFix' || action.action === 'publishFix')
        return proposal(item, action.tree!, action.action === 'publishFix');
      return perform(item, action.action);
    });
  } catch (error) {
    try {
      if (!(error instanceof Moved)) throw error;
      await withScope(name, () => followMove(root, name, state, error));
      moved = true;
      if (action)
        throw new Error(
          `The repository moved to ${shown(error.to)}, and GritShip followed it. Choose the action again.`,
          { cause: error },
        );
    } catch (why) {
      state.error = reason(why);
      if (action) log(state, action, state.error);
    }
  } finally {
    busy.delete(folder);
    if (moved || find(name, root)?.repo === repo) checkpoint();
  }
  // The owner asked for the pull requests, and Helm comes back by itself.
  if (moved && !action && !io.automatic) return run(value, null, io);
  const report = view();
  if (previewFix) report.previewFix = previewFix;
  if (io.automatic && io.again && !action && advanced && !stale && !report.error && active()) {
    const more = report.pulls.some((pr) => {
      if (pr.held || pr.draft || pr.number === stopped) return false;
      if (changedBase || pr.next === 'review') return true;
      if (pr.next === 'prepare' || pr.next === 'publish' || pr.next === 'verify')
        return active(pr.task?.worker ?? 'forge');
      return (
        mode === 'autonomous' &&
        pr.task &&
        pr.next !== 'wait' &&
        pr.next !== 'owner' &&
        active(pr.task.worker)
      );
    });
    if (more) io.again();
  }
  return report;
}
