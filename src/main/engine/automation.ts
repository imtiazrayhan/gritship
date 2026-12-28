import { confirmed } from '../../shared/deployment';
import { randomBytes } from 'node:crypto';
import type { Task } from '../../shared/board';
import type { Automation, PostHogConfig, Goal, Opportunity } from '../../shared/outcomes';
import { assess, opportunities } from './experiment';
import type { Vault } from './mail';
import { managedFlag } from './managedFlag';
import { stale, type Connection, type Manager } from './outcomeState';

const DAY = 86400000;
const empty = { exposed: 0, converted: 0, errors: 0 };
type Result = Automation['history'][number]['decision'];
function design(growth: boolean, history: Automation['history'], target?: Opportunity): Manager {
  const prefix = target?.metric === 'conversion' ? 'signup' : 'activation';
  return {
    phase: 'design',
    flag: 'gritship-' + prefix + '-' + randomBytes(8).toString('hex'),
    credential: '',
    history,
    ...(growth && { growth: true as const, target }),
  };
}

function verified(task: Task, flag: string) {
  if (
    task.key !== flag ||
    task.kind === 'content' ||
    task.defect ||
    task.by === 'you' ||
    task.agent ||
    task.outside ||
    task.closed?.as === 'unwanted' ||
    !task.todo.includes(flag)
  )
    return false;
  const f = task.forged;
  if (!f?.ok || !f.released?.ok || f.released.test !== 'held' || f.released.undo) return false;
  const r = f.released;
  if (
    !f.pushed?.ok ||
    f.pushed.commit !== r.commit ||
    !confirmed(r) ||
    (r.expectsTrial && !r.trial)
  )
    return false;
  const checks = f.checks;
  const trial = f.released.trial;
  const review = f.review?.read ? (f.review.again ?? f.review) : undefined;
  return !!(
    review?.read &&
    !review.found.length &&
    checks?.ran &&
    (!checks.workflow || checks.workflow.status === 'passed') &&
    checks.steps.some((s) => s.name === 'test' && !s.empty) &&
    !checks.marks &&
    !f.held?.length &&
    !checks.left.length &&
    checks.steps.every((s) => s.ok) &&
    (!trial ||
      (trial.end?.ran &&
        trial.end.steps.length &&
        !trial.end.left.length &&
        !trial.end.marks &&
        trial.end.steps.every((s) => s.ok && !s.empty)))
  );
}

export function guard(c: Connection | undefined, now: Date) {
  if (!c) return false;
  const d = c.data;
  return (
    c.failed ||
    stale(c, now) ||
    d.source !== 'sentry' ||
    (d.current >= d.previous + 5 && d.current >= 1.5 * d.previous)
  );
}

export interface Run {
  name: string;
  repo: string;
  vault: Vault;
  flag: typeof managedFlag;
  checkpoint: () => void;
  tasks: readonly Task[];
  unsafe: boolean;
  goal: Goal | null;
  growth: boolean;
  at: Date;
}

// Bind write authority to this project and the exact transition. A saved flag ID,
// plan or pending rollout cannot be substituted by editing outcomes.json.
function binding(run: Run, config: PostHogConfig, m: Manager) {
  return JSON.stringify([
    run.name,
    run.repo,
    config,
    m.phase,
    m.flag,
    m.id ?? null,
    m.removing ?? false,
    // Existing authorizations remain activation-only, with their original binding.
    ...(m.growth || m.target ? [m.growth ?? false, m.target ?? null] : []),
  ]);
}

export async function manage(
  c: Connection,
  run: Run,
  input?: string | null,
): Promise<string | null> {
  if (c.config.source !== 'posthog' || c.data.source !== 'posthog') return 'Connect PostHog first.';
  const config = c.config,
    data = c.data;
  const { at, vault, flag, checkpoint } = run;
  const current = c.manager;
  const target = () =>
    !c.failed && !stale(c, at)
      ? opportunities(data, run.goal, at).find((o) => o.feasible)
      : undefined;
  let token: string;
  let m: Manager;
  async function save(next: Manager, plan: PostHogConfig['experiment']) {
    const target = { ...config, experiment: plan };
    const encrypted = await vault.seal(
      JSON.stringify({ token, binding: binding(run, target, next) }),
    );
    if (!encrypted) throw new Error();
    m = { ...next, credential: encrypted.toString('base64') };
    c.manager = m;
    if (plan) config.experiment = plan;
    else {
      delete config.experiment;
      delete data.experiment;
    }
    checkpoint();
  }
  try {
    if (typeof input === 'string') {
      if (current || config.experiment) return 'Finish the existing comparison first.';
      if (!/^[!-~]{1,1024}$/.test(input)) return 'Enter a PostHog management key.';
      token = input;
      const next = design(run.growth, [], run.growth ? target() : undefined);
      await flag(config, token, next.flag, 'check');
      await save(next, undefined);
      return null;
    }
    if (!current) return null;
    if (input === null && ['ready', 'design', 'paused'].includes(current.phase)) {
      delete c.manager;
      return null;
    }
    if (input === undefined && current.phase === 'paused') return null;
    if (
      input === undefined &&
      current.phase === 'ready' &&
      at.getTime() - Date.parse(current.history.at(-1)!.at) < 7 * DAY
    )
      return null;
    const clear = JSON.parse(await vault.unseal(Buffer.from(current.credential, 'base64')));
    if (typeof clear.token !== 'string' || clear.binding !== binding(run, config, current))
      throw new Error();
    token = clear.token;
    m = current;
    if (m.phase === 'ready') {
      await save(design(!!m.growth, m.history, m.growth ? target() : undefined), undefined);
      return null;
    }
    const shipped = run.tasks.find((task) => verified(task, m.flag));
    if (m.phase === 'design') {
      if (m.growth && !run.tasks.some((t) => t.key === m.flag) && !c.failed && !stale(c, at)) {
        const next = target();
        // Re-rank until Radar files a hypothesis. The release and the metric must then stay paired.
        if (
          next?.metric !== m.target?.metric ||
          next?.minimum !== m.target?.minimum ||
          next?.days !== m.target?.days
        )
          await save(design(true, m.history, next), undefined);
        return null;
      }
      if (!shipped || c.failed || stale(c, at) || run.unsafe || (m.growth && !m.target))
        return null;
      if (m.growth && m.target) {
        // A change can wait for review long enough for the original opportunity to disappear.
        const planned = m.target;
        const current = opportunities(data, run.goal, at).find((o) => o.metric === planned.metric);
        if (
          !current?.feasible ||
          current.weekly * planned.days < 14 * Math.max(current.minimum, planned.minimum)
        )
          return null;
      }
      const plan = {
        flag: m.flag,
        control: 'control',
        variant: 'variant',
        start: at.toISOString().slice(0, 10),
        days: m.target?.days ?? 14,
        minimum: m.target?.minimum ?? 100,
        ...(m.target && { metric: m.target.metric, startedAt: Math.floor(at.getTime() / 1000) }),
      };
      await save({ ...m, phase: 'launching', error: undefined }, plan);
      const id = await flag(config, token, m.flag, 'launch');
      await save({ ...m, id, phase: 'running' }, plan);
      return null;
    }
    // A lost launch response is ambiguous. Recover by key and restore control.
    const sample = data.experiment;
    let result: Result = 'hold';
    let reason = run.unsafe
      ? 'The service health check requires review.'
      : !shipped
        ? 'The verified release is no longer available.'
        : 'Measurement or flag state could not be confirmed.';
    if (input === null || m.removing) result = 'stopped';
    else if (
      (m.phase === 'running' || m.phase === 'promoting') &&
      shipped &&
      !run.unsafe &&
      !c.failed &&
      !stale(c, at) &&
      sample &&
      config.experiment
    ) {
      const { variant: v, control: b } = sample;
      const harm =
        v.exposed >= 30 &&
        b.exposed >= 30 &&
        v.errors >= 5 &&
        v.errors / v.exposed > b.errors / b.exposed;
      if (harm) reason = 'The variant showed a higher exception rate.';
      else if (
        m.growth &&
        sample.complete &&
        (!config.experiment.startedAt ||
          at.getTime() / 1000 < config.experiment.startedAt + (config.experiment.days + 1) * 86400)
      )
        reason = 'The reported window closed before the last exposure could mature.';
      else {
        const outcome = assess(sample, config.experiment);
        reason = outcome.reason;
        if (outcome.decision === 'wait') return null;
        result = outcome.decision;
      }
    }
    const promote = result === 'winner';
    await save(
      {
        ...m,
        phase: promote ? 'promoting' : 'stopping',
        removing: result === 'stopped',
        error: undefined,
      },
      config.experiment,
    );
    await flag(config, token, m.flag, promote ? 'variant' : 'control', m.id);
    if (m.removing) {
      delete c.manager;
      delete config.experiment;
      delete data.experiment;
      return null;
    }
    const history = [
      ...m.history,
      {
        at: at.toISOString(),
        flag: m.flag,
        decision: result,
        reason,
        ...(m.target && { target: m.target }),
        ...(shipped && { task: shipped.id }),
        control: sample?.control ?? empty,
        variant: sample?.variant ?? empty,
      },
    ].slice(-20);
    const pause =
      result === 'hold' ||
      (history.length >= 2 && history.slice(-2).every((h) => h.decision !== 'winner'));
    await save(
      {
        phase: pause ? 'paused' : 'ready',
        flag: m.flag,
        history,
        credential: '',
        ...(m.growth && { growth: true as const }),
      },
      undefined,
    );
    return null;
  } catch {
    if (c.manager) c.manager.error = 'Check PostHog. Flag state is unconfirmed.';
    return 'Could not confirm PostHog flag state. Check the key and flag in PostHog before retrying.';
  }
}
