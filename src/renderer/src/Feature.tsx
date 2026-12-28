import { useId, useRef } from 'react';
import type { Chat } from '../../shared/chat';
import type { Choice, Feature, Proposal } from '../../shared/feature';
import type { Screen } from './desk';
import { Badge, Panel } from './Parts';
import { to } from './route';
import { moment } from './planning';
import './chat.css';

type Open = Pick<Screen, 'desk' | 'state'>;

function Requirements({ feature }: { feature: Feature }) {
  return (
    <dl className="feature-spec">
      <div>
        <dt>Why this option</dt>
        <dd>{feature.why}</dd>
      </div>
      <div>
        <dt>Scope</dt>
        <dd>{feature.scope}</dd>
      </div>
      <div>
        <dt>Success criteria</dt>
        <dd>{feature.acceptance}</dd>
      </div>
    </dl>
  );
}

function taskLinks(project: string, ids: number[]) {
  return ids.map((id) => (
    <a key={id} href={to(project, { on: 'task', id })}>
      Task #{id}
    </a>
  ));
}

/** The overview chat scrolls to the newest words. Open the full draft at the
 * top of its own dialog so that the scope appears before the decision. */
export function FeatureCard({
  desk,
  state,
  chat,
  proposal,
  latest,
}: Open & {
  chat: Chat;
  proposal: Proposal;
  latest: boolean;
}) {
  const title = useId();
  const box = useRef<HTMLDialogElement>(null);
  const { board } = state.facts;
  const decision = board?.features?.find((one) => one.id === proposal.id);
  const pending = latest && !decision;
  const locked = !board || chat.answering || state.doing.chat === chat.id;
  const count = proposal.tasks.length;
  const tasks = count === 1 ? '1 task' : count + ' tasks';
  const choose = (choice: Choice) => {
    box.current?.close();
    desk.acts.decide(chat.id, proposal.id, choice);
  };
  return (
    <div className="feature-card">
      <div className="row">
        <Badge tone={pending ? 'blue' : 'grey'}>
          {decision
            ? decision.tasks.length
              ? 'Approved'
              : 'Declined'
            : pending
              ? 'Proposal'
              : 'Earlier draft'}
        </Badge>
        <strong>{proposal.title}</strong>
      </div>
      <p>{proposal.why}</p>
      <div className="row">
        <button
          type="button"
          className="button"
          aria-haspopup="dialog"
          onClick={() => box.current?.showModal()}
        >
          {pending ? 'Review proposal · ' + tasks : 'View proposal'}
        </button>
        {decision && taskLinks(desk.project.name, decision.tasks)}
      </div>
      <dialog className="feature-review" aria-labelledby={title} ref={box}>
        <div className="row">
          <h2 id={title} tabIndex={-1}>
            {proposal.title}
          </h2>
          <button type="button" className="button" onClick={() => box.current?.close()}>
            Back to chat
          </button>
        </div>
        <Requirements feature={proposal} />
        <h3>{count > 1 && desk.project.repo ? 'Tasks in delivery order' : 'Proposed work'}</h3>
        <ol>
          {proposal.tasks.map((step, index) => (
            <li key={index}>
              <span className="hint">
                {index + 1} · {step.kind === 'code' ? 'Code' : 'Content'} ·{' '}
                {step.priority.toUpperCase()}
              </span>
              <h3>{step.title}</h3>
              <p>{step.todo}</p>
              <p className="note">
                <strong>Acceptance check</strong> · {step.done}
              </p>
            </li>
          ))}
        </ol>
        {pending && (
          <>
            <p className="note">
              {desk.project.repo
                ? 'Helm can assign eligible work on a later round under your Autopilot settings.'
                : 'These tasks stay manual because this project has no repository.'}
              {count > 1 &&
                desk.project.repo &&
                ' Each step waits for the previous one to pass checks and be merged or deployed.'}{' '}
              To change the draft, ask Helm in chat.
            </p>
            <div className="row">
              <button
                type="button"
                className="button"
                disabled={locked}
                onClick={() => choose('decline')}
              >
                Decline
              </button>
              <button
                type="button"
                className="button primary"
                disabled={locked}
                onClick={() => choose('approve')}
              >
                Approve and add {tasks}
              </button>
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}

export function FeatureHistory({ desk, state }: Open) {
  const { board, chats } = state.facts;
  const features = board?.features;
  if (!features?.length) return null;
  const { name } = desk.project;
  return (
    <Panel title="Feature decisions">
      <div className="body feature-history">
        {features.toReversed().map((one) => (
          <details className="shut" key={one.id}>
            <summary>
              <Badge tone="grey">{one.tasks.length ? 'Approved' : 'Declined'}</Badge>
              {one.title}
              <span className="hint">{moment(one.at)}</span>
            </summary>
            <Requirements feature={one} />
            <div className="row">
              {chats?.chats.some(
                (chat) =>
                  chat.id === one.chat &&
                  chat.messages.some((m) => m.by === 'agent' && m.proposal?.id === one.id),
              ) && <a href={to(name, { on: 'chat', id: one.chat })}>Open discussion</a>}
              {taskLinks(name, one.tasks)}
            </div>
          </details>
        ))}
      </div>
    </Panel>
  );
}
