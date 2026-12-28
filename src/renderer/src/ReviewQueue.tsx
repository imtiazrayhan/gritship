import { waitingDecisions, waitingDrafts } from './counting';
import type { Facts, Screen } from './desk';
import { Icon } from './Icon';
import { By, Dot } from './Parts';
import { filer } from './planning';
import { to, whoIs } from './route';
import { brief } from './surveying';
import { whom } from './signaling';
import { when } from './telling';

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
      detail: question?.text || task.why || task.todo || task.evidence,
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
  return [...decisions, ...drafts];
}

export type ReviewItem = ReturnType<typeof reviewQueue>[number];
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
  const queue = reviewQueue(facts, waits);
  const recent = (facts.board?.tasks ?? [])
    .flatMap((task) => {
      const did = task.forged;
      return did?.ok && did.pushed?.ok && did.pushed.at
        ? [{ task, at: did.pushed.at, who: did.worker ?? 'forge' }]
        : [];
    })
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 3);
  const ready = facts.board && facts.signal?.readable && facts.helm;
  return (
    <aside className="watch" aria-label="Project updates">
      <div className="watch-heading">
        <h2>For your review</h2>
        <a href={to(name, { on: 'studio' })}>
          {queue.length === 1 ? '1 item' : `${queue.length} items`}
        </a>
      </div>
      {queue.slice(0, 2).map((one, i) => (
        <article key={one.kind + one.id}>
          <div className="review-tag">
            <By who={one.who} /> · {one.subtitle} {one.at && <time>{when(one.at)}</time>}
          </div>
          <h3>{one.title}</h3>
          <p>{one.detail}</p>
          <div className="review-action">
            <a className={i === 0 ? 'button review-first' : 'button'} href={reviewLink(name, one)}>
              {one.kind === 'draft'
                ? 'Read draft'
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
          <h3>{ready ? 'You’re caught up' : 'No reviews loaded'}</h3>
          <p>
            {ready
              ? 'New decisions and outreach drafts will appear here.'
              : 'Check your task board and drafts for updates.'}
          </p>
          <a href={to(name, { on: 'tasks', tab: 'open' })}>
            View tasks <Icon name="right" />
          </a>
        </div>
      )}
      {queue.length > 2 && (
        <a className="all-reviews" href={to(name, { on: 'studio' })}>
          View all {queue.length} in Studio <Icon name="right" />
        </a>
      )}
      <div className="recent">
        <div className="watch-heading">
          <h3>{recent.length ? 'Recently pushed' : 'Recent activity'}</h3>
          <a href={to(name, { on: 'activity', who: null })}>
            Activity <Icon name="right" size={14} />
          </a>
        </div>
        {recent.map(({ task, who, at }) => (
          <a key={task.id} href={to(name, { on: 'task', id: task.id })}>
            <Dot who={who} />
            <span>{task.title}</span>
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
    </aside>
  );
}
