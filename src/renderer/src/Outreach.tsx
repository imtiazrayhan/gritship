import { useId, useState } from 'react';
import {
  blocked,
  due,
  outcomes,
  performanceOf,
  phase,
  pitchFor,
  WAIT_DAYS,
  type ConversationRef,
  type OutreachAction,
  type OutreachResult,
} from '../../shared/outreach';
import type { Draft, Signal } from '../../shared/signal';
import type { Line } from './beaconing';
import { Badge, More, Panel, Said } from './Parts';
import { to } from './route';

type Act = (action: OutreachAction) => Promise<OutreachResult>;
type Controls = { signal: Signal; act: Act; project: string };

function useChange(act: Act) {
  const [pending, setPending] = useState(false);
  const [said, setSaid] = useState<Line | null>(null);
  const run = async (action: OutreachAction, message?: string) => {
    if (pending) return;
    setPending(true);
    setSaid(null);
    try {
      const result = await act(action);
      if (!result.ok) setSaid({ text: result.why, problem: true });
      else {
        if (message) setSaid({ text: message, problem: false });
        return result;
      }
    } catch {
      setSaid({ text: 'Could not update outreach. Try again.', problem: true });
    } finally {
      setPending(false);
    }
  };
  return { pending, said, run };
}

export function LinkOutreach({ project, signal, act, service, id }: Controls & ConversationRef) {
  const { pending, said, run } = useChange(act);
  const linked = pitchFor(signal, service, id);
  if (linked)
    return (
      <OutreachControls
        key={linked.id}
        project={project}
        draft={linked}
        signal={signal}
        act={act}
        inMailbox
      />
    );
  const available = signal.drafts.filter((draft) => {
    const contact = signal.outreach?.contacts[draft.id];
    return draft.closed?.as === 'sent' && !contact?.manual && !contact?.replied;
  });
  if (!available.length) return null;
  return (
    <More title="Link to a sent pitch">
      <form
        className="words"
        onSubmit={(e) => {
          e.preventDefault();
          const pitch = Number(new FormData(e.currentTarget).get('pitch'));
          void run({ do: 'link', id: pitch, thread: { service, id } });
        }}
      >
        <p className="hint">
          Link this reply if Mailbox missed the match. It will count as a reply in Signal.
        </p>
        <select name="pitch" required defaultValue="" aria-label="Sent pitch">
          <option value="" disabled>
            Choose a sent pitch
          </option>
          {available.reverse().map((d) => (
            <option value={d.id} key={d.id}>
              {d.email} · {d.subject}
            </option>
          ))}
        </select>
        <div className="row">
          <button className="button" type="submit" disabled={pending}>
            Link reply
          </button>
        </div>
        <Said line={said} />
      </form>
    </More>
  );
}

export function OutreachControls({
  project,
  signal,
  draft,
  act,
  inMailbox = false,
}: Controls & { draft: Draft; inMailbox?: boolean }) {
  const { pending, said, run } = useChange(act);
  const [follow, setFollow] = useState<string | null>(null);
  const [copied, setCopied] = useState<Line | null>(null);
  const { id } = draft;
  const contact = signal.outreach?.contacts[id];
  const thread = contact?.manual ?? contact?.thread;
  const stop = blocked(signal, draft);
  const ready = due(signal, draft);
  const sent = draft.closed?.as === 'sent';
  const outcome = phase(signal, draft);
  const control = useId();
  const check = async (copy: boolean) => {
    setCopied(null);
    const result = await run({ do: 'follow', id });
    if (!result?.text) {
      setFollow(null);
      return;
    }
    if (!copy || !follow) {
      setFollow(result.text);
      return;
    }
    try {
      await navigator.clipboard.writeText(follow);
      setCopied({
        text: 'Copied. Paste this into the original conversation in your mail app.',
        problem: false,
      });
    } catch {
      setCopied({ text: 'Select the text above to copy it.', problem: true });
    }
  };
  if (signal.outreach?.unreadable)
    return (
      <p className="note problem">
        Check the outreach record and do-not-contact list before sending.
      </p>
    );
  return (
    <div className="words">
      {sent && (
        <>
          <div className="row">
            <Badge tone={outcome === 'Bounced' || contact?.optedOut ? 'amber' : 'blue'}>
              {outcome}
            </Badge>
            {inMailbox ? (
              <a href={to(project, { on: 'drafts', tab: 'sent', id })}>View original pitch</a>
            ) : (
              thread && <a href={to(project, { on: 'mailbox', talk: thread })}>Open conversation</a>
            )}
          </div>
          {inMailbox && (
            <p className="hint">
              {draft.subject} · {draft.why}
            </p>
          )}
          {contact?.manual && (
            <div className="row">
              <button
                type="button"
                className="button"
                disabled={pending}
                onClick={() => void run({ do: 'unlink', id })}
              >
                Unlink reply
              </button>
            </div>
          )}
          <label htmlFor={control}>Outreach outcome</label>
          <select
            id={control}
            disabled={pending}
            value={contact?.outcome ?? ''}
            onChange={(e) => {
              const selected = outcomes.find((one) => one === e.currentTarget.value) ?? null;
              void run({ do: 'outcome', id, outcome: selected });
            }}
          >
            <option value="">Use observed status</option>
            <option value="replied">Replied</option>
            <option value="interested">Interested</option>
            <option value="successful">
              {draft.kind === 'link' ? 'Backlink confirmed' : 'Partnership started'}
            </option>
            <option value="declined">Declined</option>
            <option value="bounced">Bounced</option>
          </select>
        </>
      )}
      {contact?.optedOut && !stop && (
        <p className="hint">
          Possible opt-out. Follow-ups are on hold. Block this address across projects if confirmed.
        </p>
      )}
      {stop ? (
        <p className="hint">
          On the do-not-contact list for all projects. Manage this list in Signal.
        </p>
      ) : (
        <div className="row">
          <button
            className="button"
            type="button"
            disabled={pending}
            onClick={() => void run({ do: 'block', email: draft.email })}
          >
            Do not contact
          </button>
          {ready && follow === null && (
            <button
              type="button"
              className="button"
              disabled={pending}
              onClick={() => void check(false)}
            >
              {pending ? 'Checking…' : contact?.prepared ? 'Review follow-up' : 'Draft follow-up'}
            </button>
          )}
          {ready && (
            <button
              className="button"
              type="button"
              disabled={pending}
              onClick={() => void run({ do: 'followed', id })}
            >
              I followed up
            </button>
          )}
        </div>
      )}
      {ready &&
        (follow !== null ? (
          <>
            <label htmlFor={control + '-follow'}>Follow-up for {draft.email}</label>
            <textarea
              id={control + '-follow'}
              rows={7}
              value={follow}
              disabled={pending}
              onChange={(e) => {
                setCopied(null);
                setFollow(e.currentTarget.value);
              }}
            />
            <div className="row">
              <button
                className="button"
                type="button"
                disabled={pending || !follow.trim()}
                onClick={() => void check(true)}
              >
                {pending ? 'Checking…' : 'Copy follow-up'}
              </button>
            </div>
            <p className="hint">
              Nothing sends here. Review the original conversation before sending from your mail
              app. Your edits last while this draft is open.
            </p>
            <Said line={copied} />
          </>
        ) : (
          <p className="hint">
            Signal checks the original conversation and any tracked article before preparing one
            draft to copy. It never sends a follow-up.
          </p>
        ))}
      <Said line={said} />
    </div>
  );
}

export function OutreachSettings({ signal, act }: { signal: Signal; act: Act }) {
  const { pending, said, run } = useChange(act);
  const [email, setEmail] = useState('');
  const blocked = signal.outreach?.blocked ?? [];
  const days = signal.outreach?.days ?? WAIT_DAYS;
  const id = useId();
  return (
    <More title="Follow-ups and do-not-contact list">
      <form
        className="words"
        onSubmit={(event) => {
          event.preventDefault();
          void run(
            { do: 'wait', days: Number(new FormData(event.currentTarget).get('days')) },
            'Follow-up timing saved.',
          );
        }}
      >
        <label htmlFor={id}>Days before a follow-up is due</label>
        <div className="row">
          <select id={id} name="days" key={days} defaultValue={days}>
            {Array.from({ length: 30 }, (_, i) => (
              <option value={i + 1} key={i}>
                {i + 1} {i ? 'days' : 'day'}
              </option>
            ))}
          </select>
          <button type="submit" className="button" disabled={pending}>
            Save timing
          </button>
        </div>
        <p className="hint">
          Only confirmed sends through a connected account qualify. Link requests also need a
          tracked article. Review follow-up drafts under Sent.
        </p>
      </form>
      <form
        className="words"
        onSubmit={(event) => {
          event.preventDefault();
          void run({ do: 'block', email }).then((result) => {
            if (result?.ok) setEmail('');
          });
        }}
      >
        <label htmlFor={id + '-block'}>Do not contact across all projects</label>
        <input
          id={id + '-block'}
          type="email"
          value={email}
          required
          maxLength={254}
          disabled={pending}
          onChange={(e) => setEmail(e.currentTarget.value)}
          placeholder="name@example.org"
        />
        <div className="row">
          <button type="submit" className="button" disabled={pending}>
            Block address
          </button>
        </div>
        <p className="hint">
          Signal skips blocked addresses for outreach. Your personal replies in Mailbox stay
          available.
        </p>
      </form>
      {blocked.map((one) => (
        <div className="row" key={one}>
          <span>{one}</span>
          <button
            type="button"
            className="button"
            disabled={pending}
            aria-label={'Allow outreach to ' + one}
            onClick={() => void run({ do: 'allow', email: one })}
          >
            Allow outreach
          </button>
        </div>
      ))}
      <Said line={said} />
    </More>
  );
}

export function OutreachPanel({
  signal,
  act,
  project,
  check,
  reading,
  failed,
}: Controls & { check?: () => void; reading: boolean; failed?: boolean }) {
  const counts = performanceOf(signal.drafts, signal.outreach);
  const metrics = [
    ['Sent', counts.sent],
    ['Replies', counts.replies],
    [
      'Reply rate',
      counts.sent
        ? ((counts.replies * 100) / counts.sent).toLocaleString(undefined, {
            maximumFractionDigits: 1,
          }) + '%'
        : '—',
    ],
    ['Positive replies', counts.positive],
    ['Backlinks', counts.backlinks],
    ['Partnerships', counts.partnerships],
    ['Bounces', counts.bounces],
  ] as const;
  const eligible = signal.drafts.filter((draft) => due(signal, draft));
  return (
    <>
      <Panel
        title="Outreach results"
        right={
          counts.sent > 0 && (
            <a href={to(project, { on: 'drafts', tab: 'sent', id: null })}>View sent pitches</a>
          )
        }
      >
        {signal.outreach?.unreadable || !signal.readable ? (
          <p className="body note problem">
            Could not read the outreach records. Check Signal and the do-not-contact list.
          </p>
        ) : (
          <>
            <dl className="stats">
              {metrics.map(([name, value]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd className="number">{value}</dd>
                </div>
              ))}
            </dl>
            <div className="body words">
              {failed && !reading && (
                <p className="note problem" role="status">
                  Some replies could not be checked.{' '}
                  <a href={to(project, { on: 'mailbox', talk: null })}>Open Mailbox</a> to review
                  the connection.
                </p>
              )}
              <p className="hint">
                All sent pitches, including those you marked sent. Replies come from Mailbox matches
                and your saved outcomes. Mark positive replies as interested. No opens or clicks are
                tracked.
              </p>
              <div className="row">
                {check && (
                  <button type="button" className="button" disabled={reading} onClick={check}>
                    {reading ? 'Checking…' : 'Check for replies'}
                  </button>
                )}
                {eligible.length > 0 && (
                  <a
                    className="button"
                    href={to(project, { on: 'drafts', tab: 'sent', id: eligible[0]!.id })}
                  >
                    {eligible.length} {eligible.length === 1 ? 'follow-up' : 'follow-ups'} due
                  </a>
                )}
              </div>
            </div>
          </>
        )}
      </Panel>
      <OutreachSettings signal={signal} act={act} />
    </>
  );
}
