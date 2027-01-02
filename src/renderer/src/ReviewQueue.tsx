import { useState, useEffect } from 'react';
import { confirmed } from '../../shared/deployment';
import { passed } from '../../shared/initiative';
import { deliveryOf, demonstrated } from '../../shared/verification';
import { scheduledPull } from '../../shared/sentinel';
import type { Task } from '../../shared/board';
import { pullDecisions, waitingDecisions, waitingDrafts } from './counting';
import type { Facts, Screen } from './desk';
import { Icon } from './Icon';
import { By, Dot } from './Parts';
import { filer, reason } from './planning';
import { to, whoIs } from './route';
import { brief } from './surveying';
import { whom } from './signaling';
import { when } from './telling';

export function cause(task: Task) {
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
    const pull =
      stands.kind === 'change'
        ? facts.pulls?.pulls.find(
            (item) => item.next === 'owner' && (item.number === pr || item.task?.id === task.id),
          )
        : undefined;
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
      question,
      title: task.title,
      pull,
      subtitle: pr ? `PR #${pr}` : `Task #${task.id}`,
      status: pull
        ? 'Review pull request'
        : did?.ok && did.pushed && !did.pushed.ok
          ? 'Push failed'
          : stands.text,
      inspect: stands.kind === 'release' || stands.kind === 'check',
      detail:
        question?.text ||
        pull?.problem ||
        pull?.blockers[0] ||
        pull?.manual[0] ||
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
export function reviewLink(name: string, item: ReviewItem) {
  if (item.kind === 'task' && item.pull) return to(name, { on: 'pulls', review: item.pull.number });
  const { id, kind } = item;
  return to(name, { on: 'studio', item: { kind, id } });
}

function summary(item: ReviewItem) {
  if (item.kind === 'draft') return item.status;
  if (item.pull) return 'PR #' + item.pull.number;
  if (item.count) return `${item.count} tasks depend on this`;
  const did = item.task.forged;
  if (did?.ok && did.pushed && !did.pushed.ok) return item.status;
  const checks = did?.ok ? did.checks : null;
  if (item.change && checks?.ran && passed(checks)) {
    return (
      <span className="passed">
        <Icon name="check" size={14} />{' '}
        {checks.steps.length === 1 ? '1 check passed' : `${checks.steps.length} checks passed`}
      </span>
    );
  }
  return item.change ? 'Review checks' : item.status;
}

export function PullDecisions({
  project,
  facts,
  lead = false,
}: {
  project: Screen['desk']['project'];
  facts: Facts;
  lead?: boolean;
}) {
  if (!project.repo || facts.helm?.one) return null;
  const pulls = pullDecisions(facts);
  const report = facts.pulls;
  const last =
    !report?.error && report?.at && !Number.isNaN(Date.parse(report.at)) ? when(report.at) : null;
  return (
    <div className="github-decisions">
      {pulls.map((p, index) => {
        const href = to(project.name, { on: 'pulls', review: p.number });
        const reason = p.problem || p.blockers[0] || p.manual[0] || 'Review this pull request';
        return lead && index === 0 ? (
          <article key={p.number}>
            <div className="review-tag">
              <Icon name="pulls" /> Pull request #{p.number}
            </div>
            <h3>{p.title}</h3>
            <p>{reason}</p>
            <div className="review-action">
              <a className="button review-first" href={href}>
                Review pull request <Icon name="right" />
              </a>
            </div>
          </article>
        ) : (
          <a key={p.number} href={href} className="another-review">
            <Icon name="pulls" />
            <span>
              #{p.number} {p.title}
              <small>{reason}</small>
            </span>
            <Icon name="right" size={16} />
          </a>
        );
      })}
      <a
        className="last-check"
        title={last && report?.at ? new Date(report.at).toLocaleString() : undefined}
        href={to(project.name, { on: 'pulls' })}
      >
        {report === null || report?.error ? 'Couldn’t check pull requests. ' : ''}
        {last
          ? 'GitHub · Last checked ' + last
          : report === null || report?.error
            ? 'Try again'
            : 'Pull requests haven’t been checked'}
        <Icon name="right" size={14} />
      </a>
    </div>
  );
}

export function Watch({
  desk: { project, acts },
  state: { facts, doing, said },
  waits,
}: Pick<Screen, 'desk' | 'state'> & { waits: ReturnType<typeof waitingDecisions> }) {
  const { name } = project;
  const pulls = pullDecisions(facts, waits);
  const all = reviewQueue(facts, waits);
  const queue = all.filter((item) => !outreach(item));
  const drafts = all.filter(outreach);
  const { helm, board } = facts;
  const count = queue.length + pulls.length + Number(!!helm?.asks);
  const one = queue[0] ?? (!count ? drafts[0] : undefined);
  const note = one?.kind === 'task' ? one.question : undefined;
  const [answered, setAnswered] = useState<number | null>(null);
  const reply = async (id: number, words: string) => {
    setAnswered(null);
    if (await acts.comment(id, words)) setAnswered(id);
  };
  const capacity = helm?.capacity;
  const scheduled = (facts.board?.tasks ?? []).filter((t) => {
    const action = scheduledPull(t, helm?.sentinel?.work);
    return action && action !== 'shared';
  });
  const ready = board && facts.signal?.readable && helm;
  const website = !project.repo && helm?.on === false && board;
  const checking = website && (doing.read || doing.radar || website.running);
  const open = board?.tasks.some((task) => !task.closed);
  return (
    <aside className="watch" aria-label="Project updates">
      <div className="watch-heading">
        <h2>{!one && !count && website ? 'Website scan' : 'For your review'}</h2>
        {!!count && (
          <a href={to(name, { on: 'studio' })}>
            {count === 1 ? '1 item' : `${count} items`} <Icon name="right" size={14} />
          </a>
        )}
      </div>
      {answered && (
        <p className="hint" role="status">
          <a href={to(name, { on: 'task', id: answered })}>Answer saved on task #{answered}</a>
        </p>
      )}
      {one && (
        <article key={one.kind + one.id}>
          <div className="review-tag">
            <By who={one.who} /> · {one.subtitle} {one.at && <time>{when(one.at)}</time>}
          </div>
          <h3>{one.title}</h3>
          <p>{one.detail}</p>
          {note?.choices?.length && one.kind === 'task' ? (
            <div className="answers" role="group" aria-label="Answer the question">
              <p className="hint">
                Your answer is saved as a comment. Helm reads it on the next round.
              </p>
              {note.choices.map((answer) => (
                <button
                  className="button"
                  type="button"
                  key={answer}
                  disabled={doing.task !== undefined}
                  onClick={() => void reply(one.id, answer)}
                >
                  {answer}
                </button>
              ))}
              <a href={reviewLink(name, one)}>Open task</a>
              {said.task?.at === one.id && (
                <p role="alert" className="note problem">
                  {said.task.text}
                </p>
              )}
            </div>
          ) : (
            <div className="review-action">
              <a className="button review-first" href={reviewLink(name, one)}>
                {one.kind === 'draft'
                  ? one.draft.tried
                    ? 'Check delivery'
                    : 'Read draft'
                  : one.pull
                    ? 'Review pull request'
                    : one.inspect
                      ? 'Inspect checks'
                      : one.task.forged?.ok
                        ? 'Review change'
                        : 'Review task'}{' '}
                <Icon name="right" size={14} />
              </a>
              <span>{summary(one)}</span>
            </div>
          )}
        </article>
      )}
      {!one && !count && website && (
        <div className="watch-empty site-result">
          <h3>
            {checking
              ? 'Checking public pages'
              : !website.last
                ? 'Check public pages'
                : website.last.ok
                  ? 'Public page check complete'
                  : 'Public page check didn’t finish'}
          </h3>
          <p role="status">
            {checking
              ? 'You can leave this screen and return for the results.'
              : !website.last
                ? 'Use Claude Code to find improvements on your website.'
                : website.last.ok
                  ? website.last.summary || 'The check finished without a summary.'
                  : reason(website.last.why, website.last.detail)}
          </p>
          {!checking && (
            <div className="review-action">
              {website.last?.ok && website.last.added > 0 && (
                <a href={to(name, { on: 'tasks', tab: 'open' })} className="button review-first">
                  View findings in Work
                </a>
              )}
              <button type="button" className="button" onClick={() => acts.radar()}>
                {website.last ? 'Check again' : 'Check public pages'}
              </button>
            </div>
          )}
          <p className="hint">Checks use your Claude plan. Autopilot is off.</p>
        </div>
      )}
      {!one && !count && !website && (
        <div className="watch-empty">
          <h3>
            {!ready
              ? 'No reviews loaded'
              : !helm.on
                ? 'Automatic starts are paused'
                : project.repo
                  ? 'No tasks or drafts to review'
                  : 'You’re caught up'}
          </h3>
          <p>
            {!ready
              ? 'Check your task board and drafts for updates.'
              : !helm.on
                ? 'Current work continues. Turn on Autopilot to resume automatic assignments.'
                : open
                  ? 'Your team will post new decisions here.'
                  : 'Add a task or ask your team what to work on next.'}
          </p>
        </div>
      )}
      {queue.slice(1, 3).map((item) => (
        <a className="another-review" key={item.kind + item.id} href={reviewLink(name, item)}>
          <Dot who={typeof item.who === 'object' ? item.who.id : item.who} />
          <span>
            {item.title}
            <small>{item.status}</small>
          </span>
          <Icon name="right" size={16} />
        </a>
      ))}
      {queue.length > 3 && (
        <a className="all-reviews" href={to(name, { on: 'studio' })}>
          View all {queue.length} reviews <Icon name="right" />
        </a>
      )}
      <PullDecisions project={project} facts={facts} lead={!one} />
      {!!drafts.length && (drafts.length > 1 || drafts[0] !== one) && (
        <div className="watch-heading">
          <h3>
            <a href={to(name, { on: 'drafts', tab: 'waiting', id: null })}>
              Outreach · {drafts.length} unsent
            </a>
          </h3>
          {drafts[0] !== one && (
            <a href={reviewLink(name, drafts[0]!)}>
              Read draft <Icon name="right" size={14} />
            </a>
          )}
        </div>
      )}
      {helm?.asks && (
        <a className="all-reviews" href={to(name, { on: 'agent', who: 'helm' })}>
          Helm needs your decision <Icon name="right" />
        </a>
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

export function evidence(task: Task) {
  const made = task.forged;
  if (!made?.ok) return;
  const out = made.released?.ok ? made.released : null;
  const place = out?.undo?.ok
    ? 'Rolled back'
    : out
      ? 'Default branch'
      : deliveryOf(task) === 'merged'
        ? 'PR merged · Live version unconfirmed'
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
      {!recent.length && facts.log?.length === 0 && <p>No activity yet.</p>}
    </div>
  );
}
