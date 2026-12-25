import { useState } from 'react';
import type { Connection, Service } from '../../shared/mail';
import type { Closed, Draft } from '../../shared/signal';
import type { Line } from './beaconing';
import { KINDS } from './mailing';
import { paragraphs } from './planning';
import {
  ABOUT,
  ABOUT_CONNECTED,
  CAUTION,
  ending,
  FINAL,
  fresh,
  halt,
  label,
  LAST,
  offer,
  sender,
  split,
  tally,
  told,
  verdict,
  whom,
  type Now,
} from './signaling';

/** What the user can do with a draft. The app is told its number, and never an address. */
interface Acts {
  /** Opens a draft that waits in the mail program of the user. */
  mail: (id: number) => void;
  /** Opens the page on which the address of a draft was read. */
  page: (id: number) => void;
  /** Writes down that the user sent a draft, or dismissed it. */
  mark: (id: number, as: Closed['as']) => void;
  /** Sends a draft through a connection of the user. */
  send: (id: number, service: Service) => void;
}

/**
 * What stands between the two presses that send a draft: who sends, to whom, the subject, and
 * that it is for good. The button in it is the only one that sends.
 */
export function Confirm({
  draft,
  connection,
  send,
  cancel,
}: {
  draft: Draft;
  connection: Connection;
  send: () => void;
  cancel: () => void;
}) {
  return (
    <div className="ask" role="group" aria-label={`Send with ${KINDS[connection.service].name}`}>
      <dl>
        <div>
          <dt>From</dt>
          <dd>{sender(connection)}</dd>
        </div>
        <div>
          <dt>To</dt>
          <dd>{draft.email}</dd>
        </div>
        <div>
          <dt>Subject</dt>
          <dd>{draft.subject}</dd>
        </div>
      </dl>
      <p className="note">{LAST}</p>
      <div className="row">
        <button type="button" className="button primary" onClick={send}>
          Send now
        </button>
        <button type="button" className="button" onClick={cancel}>
          Do not send
        </button>
      </div>
    </div>
  );
}

/**
 * One draft: who it is for and why, where the address was read, the mail, and what the user can
 * do with it. An AI wrote all of it from pages of strangers, so it is shown as text only.
 */
function Item({
  draft,
  isNew,
  locked,
  connections,
  posted,
  mail,
  page,
  mark,
  send,
}: Acts & {
  draft: Draft;
  connections: Connection[];
  /** What is said of the sending of this draft, if anything is. */
  posted: Line | undefined;
  /** True for a draft of the last run. */
  isNew: boolean;
  /** True while something is done with this draft. */
  locked: boolean;
}) {
  // The connection of the first press. The second press is in the part that this opens.
  const [asked, setAsked] = useState<Service | null>(null);
  const connection = connections.find(({ service }) => service === asked);

  return (
    <details className="task">
      <summary>
        <span className="title">{whom(draft)}</span>
        {isNew && <span className="pill yes">New</span>}
        <span className="pill off">{label(draft.kind)}</span>
        {draft.closed && (
          <span className={draft.closed.as === 'sent' ? 'pill yes' : 'pill off'}>
            {verdict(draft.closed.as)}
          </span>
        )}
      </summary>
      <dl>
        {draft.why && (
          <div>
            <dt>Why this person</dt>
            <dd>
              {paragraphs(draft.why).map((text, n) => (
                <p key={n}>{text}</p>
              ))}
            </dd>
          </div>
        )}
        <div>
          <dt>Address</dt>
          <dd>{draft.email}</dd>
        </div>
        <div>
          <dt>Page where the AI read the address</dt>
          <dd>
            <p>{draft.page}</p>
            {!draft.closed && <p className="note">{CAUTION}</p>}
            <button
              type="button"
              className="button"
              disabled={locked}
              onClick={() => page(draft.id)}
            >
              Open the page
            </button>
          </dd>
        </div>
        <div>
          <dt>Subject</dt>
          <dd>{draft.subject}</dd>
        </div>
        <div>
          <dt>Email</dt>
          <dd className="mail">{draft.body}</dd>
        </div>
      </dl>
      {!draft.closed && (
        <div className="row">
          <button
            type="button"
            className="button primary"
            disabled={locked}
            onClick={() => mail(draft.id)}
          >
            Open in your mail program
          </button>
          {connections.map(({ service }) => (
            <button
              key={service}
              type="button"
              className="button"
              disabled={locked}
              onClick={() => setAsked(service)}
            >
              Send with {KINDS[service].name}
            </button>
          ))}
          <button
            type="button"
            className="button"
            disabled={locked}
            onClick={() => mark(draft.id, 'sent')}
          >
            I sent it
          </button>
          <button
            type="button"
            className="button"
            disabled={locked}
            onClick={() => mark(draft.id, 'dismissed')}
          >
            Dismiss
          </button>
        </div>
      )}
      {/* Below the first button, and not in its place: the second click of a double click must
          not land on the button that sends. */}
      {!draft.closed && connection && !locked && (
        <Confirm
          draft={draft}
          connection={connection}
          send={() => {
            setAsked(null);
            send(draft.id, connection.service);
          }}
          cancel={() => setAsked(null)}
        />
      )}
      <div className="said" aria-live="polite">
        {!draft.closed && posted && (
          <p className={posted.problem ? 'note problem' : 'note'}>{posted.text}</p>
        )}
      </div>
      <p className="about">{draft.closed ? ending(draft.closed) : FINAL}</p>
    </details>
  );
}

/** Signal for one project: its drafts, how its last run ended, and the button that has it run. */
export function Reach({
  now,
  fault,
  acting,
  refused,
  connections,
  posted,
  run,
  ...acts
}: Acts & {
  /** What the screen knows of Signal and of what goes on. Null until the app said what is known. */
  now: Now | null;
  /** What went wrong when the app was asked about Signal, if anything did. */
  fault: string | null;
  /** The number of the draft that something is done with, or null. */
  acting: number | null;
  /** Why something was not done with a draft, when it was not. */
  refused: string | null;
  /** The mail connections of the user. Without one, no draft can be sent from here. */
  connections: Connection[];
  /** What is said of the sending of a draft, by its number. */
  posted: Partial<Record<number, Line>>;
  run: () => void;
}) {
  const { waiting, closed } = split(now?.signal.drafts ?? []);
  const said: Line[] = now ? told(now) : fault ? [{ text: fault, problem: true }] : [];
  const item = (draft: Draft) => (
    <Item
      key={draft.id}
      draft={draft}
      // A draft that the user sent or dismissed is dealt with, so it is not shown as new.
      isNew={!draft.closed && fresh(draft, now?.signal.last ?? null)}
      locked={acting === draft.id}
      connections={connections}
      posted={posted[draft.id]}
      {...acts}
    />
  );

  return (
    // Among the suggested agents, the card of Signal has the name "Signal". This part has
    // another, so that a screen reader does not name two parts alike.
    <section className="plan reach" aria-label="The drafts of Signal">
      <h2>Signal</h2>
      <p className="about">{connections.length ? ABOUT_CONNECTED : ABOUT}</p>
      {/* Said above the list: the draft that it is about can stand far from the end. */}
      <div aria-live="polite">{refused && <p className="note problem">{refused}</p>}</div>
      {waiting.length > 0 && <div className="tasks">{waiting.map(item)}</div>}
      {closed.length > 0 && (
        <details className="shut">
          <summary>{tally(closed.length)}</summary>
          <div className="tasks">{closed.map(item)}</div>
        </details>
      )}

      <div className="told" aria-live="polite">
        {said.map((line, n) => (
          <p key={n} className={line.problem ? 'note problem' : 'note'}>
            {line.text}
          </p>
        ))}
      </div>

      <div className="actions">
        <button
          type="button"
          className="button"
          disabled={!now || now.atWork || halt(now) !== null}
          onClick={run}
        >
          {offer(now?.atWork === true)}
        </button>
      </div>
    </section>
  );
}
