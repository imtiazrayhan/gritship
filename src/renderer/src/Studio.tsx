import { Fragment, useState } from 'react';
import type { Screen } from './desk';
import { DraftReview } from './DraftsScreen';
import { Icon } from './Icon';
import { Head, Said } from './Parts';
import { pullDecisions } from './counting';
import { PullDecisions, reviewQueue, reviewLink, outreach } from './ReviewQueue';
import { to, type Place } from './route';
import { TaskScreen } from './TaskScreen';
import './studio.css';

type Selection = Extract<Place, { on: 'studio' }>['item'];

export function Studio({ item, ...screen }: Screen & { item?: Selection }) {
  const { desk, state } = screen;
  const { name } = desk.project;
  const { board, signal } = state.facts;
  const queue = reviewQueue(state.facts);
  const drafts = queue.filter(outreach).length;
  const pulls = pullDecisions(state.facts);
  const pending = queue.length - drafts + pulls.length + Number(!!state.facts.helm?.asks);
  // Keep a review on the same item when the agents add work or a decision removes it.
  const [chosen, setChosen] = useState(item);
  const first = queue[0];
  if (!chosen && first && (board || state.said.radar))
    setChosen({ kind: first.kind, id: first.id });
  const selected = queue.find((one) => one.kind === chosen?.kind && one.id === chosen.id);
  const error = (!board && state.said.radar) || (!signal && state.said.signal);
  const list = (
    <nav className="review-list" aria-label="Review queue">
      <a className="studio-back" href={to(name, { on: 'overview' })}>
        <Icon name="left" />
        Back to Today
      </a>
      <div className="watch-heading">
        <h2>Review queue</h2>
        <span>{pending} pending</span>
      </div>
      <div className="queue-items">
        {queue.map((one, i) => (
          <Fragment key={one.kind + one.id}>
            {i === queue.length - drafts && (
              <div className="watch-heading">
                <h3>Outreach</h3>
                <span>{drafts} unsent</span>
              </div>
            )}
            <a href={reviewLink(name, one)} aria-current={one === selected ? 'page' : undefined}>
              <span className={one.kind}>
                <Icon
                  name={one.kind === 'draft' ? 'drafts' : one.task.forged?.ok ? 'changes' : 'tasks'}
                  size={21}
                />
              </span>
              <div>
                <strong>{one.title}</strong>
                <small>
                  {one.subtitle} · {one.status}
                </small>
              </div>
            </a>
          </Fragment>
        ))}
        <PullDecisions project={desk.project} facts={state.facts} />
        {state.facts.helm?.asks && (
          <a href={to(name, { on: 'agent', who: 'helm' })}>Helm needs your decision</a>
        )}
      </div>
    </nav>
  );
  if (selected?.kind === 'task')
    return (
      <TaskScreen
        {...screen}
        key={selected.id}
        id={selected.id}
        studio={{ queue: list, item: selected }}
      />
    );
  const draft =
    chosen?.kind === 'draft' ? signal?.drafts.find((one) => one.id === chosen.id) : undefined;
  const task =
    chosen?.kind === 'task' ? board?.tasks.find((one) => one.id === chosen.id) : undefined;
  return (
    <div className="studio">
      <aside>
        {list}
        {draft && (
          <section className="draft-notes">
            <h2>Why Signal chose this contact</h2>
            <p>{draft.why}</p>
          </section>
        )}
      </aside>
      <section className="review-pane">
        {draft ? (
          <>
            <Head title={draft.subject} sub={draft.email}>
              <a
                className="button"
                href={to(name, { on: 'drafts', id: draft.id, tab: draft.closed?.as ?? 'waiting' })}
              >
                Open drafts
              </a>
            </Head>
            <DraftReview desk={desk} state={state} draft={draft} />
          </>
        ) : (
          <>
            <Head title="Review queue" sub={name} />
            <div className="queue-rest">
              <Icon name="studio" size={32} />
              <h2>
                {error
                  ? 'Couldn’t load the review queue'
                  : !board || !signal
                    ? 'Loading the review queue…'
                    : chosen
                      ? 'This item is no longer waiting for review'
                      : !signal.readable
                        ? 'Drafts are unavailable'
                        : pulls.length
                          ? 'Pull requests need your review'
                          : state.facts.helm?.asks
                            ? 'Helm needs your decision'
                            : desk.project.repo
                              ? 'No tasks or drafts to review'
                              : 'You’re caught up'}
              </h2>
              {task && <a href={to(name, { on: 'task', id: task.id })}>{task.title}</a>}
              {!!pulls.length && (
                <a
                  className="button primary"
                  href={to(name, { on: 'pulls', review: pulls[0]?.number })}
                >
                  Review pull request
                </a>
              )}
              {!chosen && board && signal?.readable && !queue.length && !pending && (
                <p>Tasks that need your decision and drafts from Signal will appear here.</p>
              )}
              <div className="row">
                {first && (
                  <a className="button primary" href={reviewLink(name, first)}>
                    Next review <Icon name="right" />
                  </a>
                )}
                <a className="button" href={to(name, { on: 'tasks', tab: 'open' })}>
                  Tasks
                </a>
                <a className="button" href={to(name, { on: 'drafts', tab: 'waiting', id: null })}>
                  Drafts
                </a>
              </div>
            </div>
          </>
        )}
        <Said
          line={[error, state.said.draft?.text, state.said.task?.text].flatMap((text) =>
            text ? [{ text, problem: true }] : [],
          )}
        />
        <Said line={state.said.helm} />
      </section>
    </div>
  );
}
