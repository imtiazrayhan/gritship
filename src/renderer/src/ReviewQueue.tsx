import { useState, useEffect } from 'react';
import { confirmed } from '../../shared/deployment';
import { deliveryOf, demonstrated } from '../../shared/verification';
import { scheduledPull } from '../../shared/sentinel';
import type { Task } from '../../shared/board';
import { waitingDecisions, waitingDrafts } from './counting';
import type { Facts, Screen } from './desk';
import { Icon } from './Icon';
import { By, Dot } from './Parts';
import { filer } from './planning';
import { to, whoIs } from './route';
import { brief } from './surveying';
import { whom } from './signaling';
import { when } from './telling';

function cause(task: Task) {
  const made = task.forged;
  if (!made?.ok) return;
  const out = made.released?.ok ? made.released : null;
  const checks = out?.trial?.end ?? made.checks;
  const failed = checks?.ran && checks.steps.find((step) => !step.ok && !step.alone);
  if (failed) return failed.name + ' failed. ' + (failed.out?.trim().slice(0, 240) ?? '');
  if (out?.test === 'broke' || out?.seen?.up === false)
    return 'The monitored page stopped responding. Check the release and rollback status.';
  if (out?.trial?.end?.ran === false)
    return 'The required live script ' + out.trial.script + ' did not run.';
  if (out?.deployment?.revision && !confirmed(out))
    return 'The site reported a different or unconfirmed revision.';
  if (out?.expectsTrial && !out.trial?.end) return 'The required live check has no result.';
}

export function reviewQueue(facts: Facts, waits = waitingDecisions(facts)) {
  const { board, signal } = facts;
  const decisions = waits.map(({ task, stands, count }) => {
    const did = task.forged;
    const pr = did?.ok && did.opened?.ok ? did.opened.number : null;
    const question =
      stands.kind === 'question' ? task.notes?.findLast((n) => n.by === 'helm') : null;
    const who =
      stands.kind === 'question'
        ? ('helm' as const)
        : did
          ? (did.worker ?? 'forge')
          : filer(task, board?.tasks ?? []);
    return {
      kind: 'task' as const,
      id: task.id,
      task,
      who,
      title: task.title,
      subtitle: pr ? `PR #${pr}` : `Task #${task.id}`,
      status: stands.text,
      inspect: stands.kind === 'release' || stands.kind === 'check',
      detail:
        question?.text ||
        ((stands.kind === 'release' || stands.kind === 'check') && cause(task)) ||
        task.why ||
        task.todo ||
        task.evidence,
      at: question?.at ?? did?.at ?? task.added,
      count,
      change:
        stands.kind === 'change' && !(did?.ok && did.opened?.ok && did.opened.end?.as === 'closed'),
    };
  });
  const drafts = waitingDrafts({ signal }).map((draft) => ({
    kind: 'draft' as const,
    id: draft.id,
    draft,
    who: 'signal' as const,
    title: draft.subject || `Outreach to ${whom(draft)}`,
    subtitle: 'Email draft',
    status: draft.tried ? 'Check delivery' : 'Unsent',
    detail: draft.why || draft.body,
    at: draft.added,
  }));
  return [
    ...decisions,
    ...drafts.sort((a, b) => Number(!!b.draft.tried) - Number(!!a.draft.tried)),
  ];
}

export type ReviewItem = ReturnType<typeof reviewQueue>[number];
export function outreach(item: ReviewItem) {
  return item.kind === 'draft' && !item.draft.tried;
}
export function reviewLink(name: string, { id, kind }: ReviewItem) {
  return to(name, { on: 'studio', item: { kind, id } });
}

function summary(item: ReviewItem) {
  if (item.kind === 'draft') return item.status;
  if (item.count) return `${item.count} tasks depend on this`;
  const did = item.task.forged;
  const checks = did?.ok ? did.checks : null;
  if (
    item.change &&
    checks?.ran &&
    checks.steps.length &&
    !checks.left?.length &&
    checks.steps.every((step) => step.ok && !step.empty) &&
    (!checks.workflow || checks.workflow.status === 'passed')
  ) {
    return (
      <span className="passed">
        <Icon name="check" size={14} />{' '}
        {checks.steps.length === 1 ? '1 check passed' : `${checks.steps.length} checks passed`}
      </span>
    );
  }
  return item.change ? null : item.status;
}

export function Watch({
  desk: {
    project: { name },
  },
  state: { facts },
  waits,
}: Pick<Screen, 'desk' | 'state'> & { waits: ReturnType<typeof waitingDecisions> }) {
  const all = reviewQueue(facts, waits);
  const queue = all.filter((item) => !outreach(item));
  const drafts = all.filter(outreach);
  const { helm } = facts;
  const capacity = helm?.capacity;
  const scheduled = (facts.board?.tasks ?? []).filter((t) => {
    const action = scheduledPull(t, helm?.sentinel?.work);
    return action && action !== 'shared';
  });
  const ready = facts.board && facts.signal?.readable && facts.helm;
  return (
    <aside className="watch" aria-label="Project updates">
      <div className="watch-heading">
        <h2>For your review</h2>
        <a href={to(name, { on: 'studio' })}>
          {queue.length === 1 ? '1 item' : `${queue.length} items`}
        </a>
      </div>
      {queue.slice(0, 1).map((one) => (
        <article key={one.kind + one.id}>
          <div className="review-tag">
            <By who={one.who} /> · {one.subtitle} {one.at && <time>{when(one.at)}</time>}
          </div>
          <h3>{one.title}</h3>
          <p>{one.detail}</p>
          <div className="review-action">
            <a className="button review-first" href={reviewLink(name, one)}>
              {one.kind === 'draft'
                ? 'Read draft'
                : one.inspect
                  ? 'Inspect checks'
                  : one.task.forged?.ok
                    ? 'Review change'
                    : 'Review task'}{' '}
              <Icon name="right" size={14} />
            </a>
            <span>{summary(one)}</span>
          </div>
        </article>
      ))}
      {!queue.length && (
        <div className="watch-empty">
          <h3>
            {helm?.asks ? 'Helm is waiting' : ready ? 'You’re caught up' : 'No reviews loaded'}
          </h3>
          <p>
            {ready
              ? 'New decisions will appear here.'
              : 'Check your task board and drafts for updates.'}
          </p>
          <a href={to(name, { on: 'tasks', tab: 'open' })}>
            View tasks <Icon name="right" />
          </a>
        </div>
      )}
      {queue.length > 1 && (
        <a className="all-reviews" href={to(name, { on: 'studio' })}>
          View all {queue.length} in Studio <Icon name="right" />
        </a>
      )}
      {!!drafts.length && (
        <div className="watch-heading">
          <h3>
            <a href={to(name, { on: 'drafts', tab: 'waiting', id: null })}>
              Outreach · {drafts.length} unsent
            </a>
          </h3>
          <a href={reviewLink(name, drafts[0]!)}>
            Read draft <Icon name="right" size={14} />
          </a>
        </div>
      )}
      {helm?.asks && (
        <p>
          <a href={to(name, { on: 'agent', who: 'helm' })}>Helm needs your decision</a>
        </p>
      )}
      {capacity && capacity.used >= capacity.limit && (
        <div className="watch-next">
          <h3>
            {capacity.used} unfinished · limit {capacity.limit}
          </h3>
          <p>
            New work waits for an existing change to finish.{' '}
            <a href={to(name, { on: 'tasks', tab: 'open' })}>View open tasks</a>
          </p>
        </div>
      )}
      {!!scheduled.length && (
        <div className="watch-next">
          <h3>Waiting on Sentinel</h3>
          <a href={to(name, { on: 'pulls' })}>
            {scheduled.length === 1 ? '1 PR queued' : scheduled.length + ' PRs queued'}
            {helm?.looks && ' · Next check ' + when(helm.looks)}
          </a>
        </div>
      )}
    </aside>
  );
}

function evidence(task: Task) {
  const made = task.forged;
  if (!made?.ok) return;
  const out = made.released?.ok ? made.released : null;
  const place = out?.undo?.ok
    ? 'Rolled back'
    : out
      ? 'Default branch'
      : deliveryOf(task) === 'merged'
        ? 'PR merged'
        : made.opened?.ok
          ? made.opened.end
            ? 'PR closed'
            : 'PR opened'
          : 'Branch pushed';
  const live = !out
    ? null
    : out.test === 'held'
      ? confirmed(out)
        ? 'Site available · revision confirmed'
        : out.deployment?.revision
          ? 'Site available · revision unconfirmed'
          : 'Site available · revision unknown'
      : out.test === 'unmonitored'
        ? 'No site check'
        : out.test === 'broke' || out.seen?.up === false
          ? 'Site unavailable'
          : 'Site check incomplete';
  return [place, live, demonstrated(task)].filter(Boolean).join(' · ');
}

export function Recent({ name, facts }: { name: string; facts: Facts }) {
  const key = 'gritship:harbor:' + name;
  const [last] = useState(() => {
    try {
      return Number(window.localStorage.getItem(key));
    } catch {
      return 0;
    }
  });
  const ready = !!facts.board;
  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(key, String(Date.now()));
    } catch {
      // The dates on the board remain available with local storage disabled.
    }
  }, [key, ready]);
  const recent = (facts.board?.tasks ?? [])
    .flatMap((task) => {
      const did = task.forged;
      if (!did?.ok || !did.pushed?.ok || !did.pushed.at) return [];
      const out = did.released?.ok ? did.released : undefined;
      const pr = did.opened?.ok ? did.opened : undefined;
      const at =
        out?.undo?.at ?? out?.deployment?.at ?? out?.at ?? pr?.end?.at ?? pr?.at ?? did.pushed.at;
      return [{ task, at, who: did.worker ?? 'forge' }];
    })
    .sort((a, b) => b.at.localeCompare(a.at));
  const fresh = last > 0 ? recent.filter(({ at }) => Date.parse(at) > last).length : 0;
  return (
    <div className="recent">
      <div className="watch-heading">
        <h3>
          {fresh
            ? (fresh === 1 ? '1 update' : fresh + ' updates') + ' since your last visit'
            : recent.length
              ? 'Recent changes'
              : 'Recent activity'}
        </h3>
        <a href={to(name, { on: 'activity', who: null })}>
          Activity <Icon name="right" size={14} />
        </a>
      </div>
      {recent.slice(0, fresh ? Math.min(fresh, 3) : 3).map(({ task, who, at }) => (
        <a key={task.id} href={to(name, { on: 'task', id: task.id })}>
          <Dot who={who} />
          <span>
            {task.title}
            <small>{evidence(task)}</small>
          </span>
          <time>{when(at)}</time>
        </a>
      ))}
      {!recent.length &&
        facts.log?.slice(0, 3).map((entry, i) => (
          <a key={i} href={to(name, { on: 'activity', who: whoIs(entry.who) })}>
            <Dot who={whoIs(entry.who)} />
            <span>{brief(entry, facts)}</span>
            <time>{when(entry.at)}</time>
          </a>
        ))}
      {!recent.length && !facts.log?.length && <p>No activity yet.</p>}
    </div>
  );
}
