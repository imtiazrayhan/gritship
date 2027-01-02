import { useId, useState, type FormEvent } from 'react';
import type { Connection, Service } from '../../shared/mail';
import { blocked } from '../../shared/outreach';
import type { Closed, Draft, Signal, Sought, Words } from '../../shared/signal';
import type { Line } from './beaconing';
import type { Acts as DeskActs } from './desk';
import { KINDS } from './mailing';
import { OutreachControls } from './Outreach';
import { Badge, More, Panel, Said } from './Parts';
import { moment, paragraphs } from './planning';
import {
  ABOUT,
  ABOUT_CONNECTED,
  asks,
  CAUTION,
  ending,
  FINAL,
  fresh,
  label,
  LAST,
  sender,
  sends,
  standing,
  titled,
  TOO_LONG,
} from './signaling';
import { to } from './route';
import { spot, useTyped, without } from './typed';

/** What the user can do with a draft. The app is told its number, and never an address. */
interface Acts {
  /** Opens a draft that waits in the mail program of the user. */
  mail: (id: number) => void;
  /** Opens the page on which the address of a draft was read. */
  page: (id: number) => void;
  /** Writes down that the user sent a draft, or dismissed it. */
  mark: (id: number, as: Closed['as']) => void;
  /** Saves edits to a waiting draft's subject and body, or that its email did not go out. */
  edit?: (id: number, words: Words) => Promise<boolean>;
  /** Sends a draft through a connection of the user. */
  send: (id: number, service: Service) => void;
}

// The draft scrolls in its own panel. Open above it and return focus before the dialog leaves.
function showConfirmation(dialog: HTMLDialogElement | null) {
  if (!dialog) return;
  dialog.showModal();
  return () => dialog.close();
}

/**
 * What stands between the two presses that send a draft: who sends, to whom, the subject, and
 * that it is for good. The button in it is the only one that sends.
 */
export function Confirm({
  draft,
  connection,
  send: sendNow,
  cancel,
}: {
  draft: Draft;
  connection: Connection;
  send: () => void;
  cancel: () => void;
}) {
  const title = useId();
  return (
    <dialog className="confirm" ref={showConfirmation} aria-labelledby={title} onCancel={cancel}>
      <h2 id={title} tabIndex={-1}>
        Send with {KINDS[connection.service].name}?
      </h2>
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
        <button
          type="button"
          className="button primary"
          onClick={(event) => {
            // The second click of a double click on the connection must not send.
            if (event.detail > 1) return;
            sendNow();
          }}
        >
          Send now
        </button>
        <button type="button" className="button" onClick={cancel}>
          Do not send
        </button>
      </div>
    </dialog>
  );
}

/**
 * One draft that is open: who it is for and why, where the address was read, the mail, and what
 * the user can do with it. An AI wrote all of it from pages of strangers, so it is shown as text
 * only, and nothing in it is a link.
 */
export function Letter({
  project,
  draft,
  signal,
  outreach,
  last,
  locked,
  connections,
  posted,
  nextHref,
  mail,
  page,
  mark,
  edit,
  send,
}: Acts & {
  /** The name of the project that the draft belongs to. */
  project: string;
  draft: Draft;
  signal?: Signal;
  outreach?: DeskActs['outreach'];
  /** How the last run of Signal ended. A draft that it added and that waits is new. */
  last: Sought | null;
  /** True while something is done with this draft. */
  locked: boolean;
  connections: Connection[];
  /** What is said of the sending of this draft, if anything is. */
  posted: Line | undefined;
  /** Optional link to the next waiting draft for quick triage. */
  nextHref?: string;
}) {
  // The connection of the first press. The second press is in the part that this opens.
  const [asked, setAsked] = useState<Service | null>(null);
  // Null while the form is shut.
  const [words, setWords] = useTyped<{ subject: string; body: string } | null>(
    spot(project, 'draft', draft.id),
    null,
  );
  const { subject, body } = words ?? draft;
  // The words that were copied. The draft can have others after that.
  const [copied, setCopied] = useState<string | null>(null);
  const connection = connections.find(({ service }) => service === asked);
  // The first press can be older than what the app found out since.
  const stopped = signal && blocked(signal, draft);
  const asking =
    !stopped && !draft.closed && connection && !locked && sends(draft, connection.service);
  const signatures = connections.flatMap(({ service, signature }) =>
    signature ? [{ service, signature }] : [],
  );
  const signed = signatures.some(({ signature }) => body.trimEnd().endsWith(signature.trim()));

  const saveEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (!edit || !words) return;
    if (await edit(draft.id, words)) setWords(without(words, null));
  };

  const recordSent = (
    <button
      type="button"
      className="button"
      disabled={locked}
      onClick={() => mark(draft.id, 'sent')}
    >
      I sent it
    </button>
  );
  const status = standing(draft, posted);
  const actions = (
    <div className="row">
      {!draft.tried && !stopped && (
        <button
          type="button"
          className="button primary"
          disabled={locked}
          onClick={() => mail(draft.id)}
        >
          Open in your mail program
        </button>
      )}
      {connections
        .filter(({ service }) => !stopped && sends(draft, service))
        .map(({ service }) => (
          <button
            key={service}
            type="button"
            className="button"
            aria-haspopup="dialog"
            disabled={locked}
            onClick={() => setAsked(service)}
          >
            {`Send with ${KINDS[service].name}`}
          </button>
        ))}
      {!draft.tried && recordSent}
      <button
        type="button"
        className="button"
        disabled={locked}
        onClick={() => mark(draft.id, 'dismissed')}
      >
        Dismiss
      </button>
    </div>
  );
  const text = `Subject: ${draft.subject}\n\n${draft.body}`;
  const copy = () => {
    void navigator.clipboard?.writeText(text).then(
      () => setCopied(text),
      () => setCopied(null),
    );
  };

  return (
    <Panel
      title={titled(draft)}
      right={
        <>
          {!draft.closed && fresh(draft, last) && <Badge tone="blue">New</Badge>}
          {nextHref && (
            <a className="button" href={nextHref}>
              Next draft →
            </a>
          )}
        </>
      }
    >
      <div className="body letter">
        {draft.tried && !draft.closed && (
          <div className="delivery-hold">
            <h3>Delivery unknown</h3>
            <p>
              Check{' '}
              {draft.tried.through === 'gmail' ? 'Gmail’s Sent folder' : 'the Resend email log'} for{' '}
              <strong>{draft.subject}</strong> to {draft.email} around {moment(draft.tried.at)}.
            </p>
            <strong>Did you find this message?</strong>
            <p>
              Mark it sent if you found it. If you’re certain it failed, return it to drafts.
              Neither choice sends an email.
            </p>
            <div className="row">
              {recordSent}
              {draft.tried && edit && (
                <button
                  type="button"
                  className="button"
                  disabled={locked}
                  // Its words stay. What is saved is that no email went out with them.
                  onClick={() =>
                    void edit(draft.id, { subject: draft.subject, body: draft.body, unsent: true })
                  }
                >
                  It did not go out
                </button>
              )}

              <a href={to(project, { on: 'overview' })}>Leave for later</a>
            </div>
            <Said line={status.slice(0, -1)} />
          </div>
        )}
        <dl>
          <div>
            <dt>To</dt>
            <dd>{draft.email}</dd>
          </div>
          <div>
            <dt>Address from</dt>
            <dd>
              <p>{draft.page}</p>
              {draft.evidence && (
                <>
                  {draft.evidence.source && <p>Quote from · {draft.evidence.source}</p>}
                  <p className="hint">
                    {
                      {
                        verified:
                          'Signal found the address and quotation in the cited HTML. This does not confirm that the mailbox works.',
                        'missing-address':
                          'Signal could not find the address on the contact page. Check it before sending.',
                        'missing-quote':
                          'Signal could not confirm the quotation. Check the wording and source before sending.',
                        unavailable:
                          'Signal could not complete the source checks. Review the address and quotation before sending.',
                      }[draft.evidence.status]
                    }
                  </p>
                </>
              )}
              {!draft.evidence && !draft.closed && (
                <p className="hint">
                  {draft.backlink
                    ? 'Check that the email address appears on this page before sending. Signal has not verified the address.'
                    : CAUTION}
                </p>
              )}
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
          {draft.backlink && (
            <div>
              <dt>Backlink checks</dt>
              <dd>
                <p>Article · {draft.backlink.article}</p>
                <p>Looking for · {draft.resource}</p>
                {(
                  [
                    ['At draft', draft.backlink.before],
                    ['7 days', draft.backlink.week],
                    ['28 days', draft.backlink.month],
                  ] as const
                ).map(
                  ([label, check]) =>
                    check && (
                      <p key={label}>
                        {label} · {moment(check.at)} ·{' '}
                        {check.result === 'unknown'
                          ? 'Inconclusive'
                          : check.result === 'absent'
                            ? 'No link in the HTML'
                            : draft.backlink?.before.result === 'absent'
                              ? 'New link observed'
                              : 'Link present'}
                      </p>
                    ),
                )}
                <p className="hint">
                  {draft.closed?.as === 'dismissed'
                    ? 'Dismissed drafts receive no further checks.'
                    : !draft.resource || !draft.body.split('\n').includes(draft.resource)
                      ? 'The draft changed. The original link is no longer tracked.'
                      : 'Signal checks the article on runs after 7 and 28 days from sending. A link can appear for other reasons.'}
                </p>
              </dd>
            </div>
          )}
          <div>
            <dt>Why this person</dt>
            <dd>
              <p>{draft.placement ? asks(draft.kind, draft.placement) : label(draft.kind)}</p>
              {paragraphs(draft.why).map((text, n) => (
                <p key={n}>{text}</p>
              ))}
              {draft.placement && (
                <>
                  {!draft.backlink && draft.placement.page !== draft.evidence?.source && (
                    <p>{draft.placement.page}</p>
                  )}
                  <p>{draft.placement.context}</p>
                  {draft.placement.type === 'swap' && !draft.closed && (
                    <p className="hint">Signal never sends link swaps automatically.</p>
                  )}
                </>
              )}
            </dd>
          </div>
        </dl>
        {words && !draft.closed ? (
          <form className="mail words" aria-label="Edit email" onSubmit={(e) => void saveEdit(e)}>
            <label htmlFor={`draft-subject-${draft.id}`}>Subject</label>
            <input
              id={`draft-subject-${draft.id}`}
              type="text"
              maxLength={90}
              value={subject}
              onChange={(event) => setWords({ ...words, subject: event.target.value })}
              disabled={locked}
            />
            <label htmlFor={`draft-body-${draft.id}`}>Message</label>
            <textarea
              id={`draft-body-${draft.id}`}
              rows={8}
              maxLength={1000}
              value={body}
              onChange={(event) => setWords({ ...words, body: event.target.value })}
              disabled={locked}
            />
            <div className="row">
              <button
                type="submit"
                className="button primary"
                disabled={locked || !subject.trim() || !body.trim()}
              >
                Save draft
              </button>
              {!signed &&
                signatures.map(({ service, signature }) => (
                  <button
                    key={service}
                    type="button"
                    className="button"
                    disabled={locked}
                    onClick={() =>
                      setWords({ ...words, body: `${body.trimEnd()}\n\n${signature}` })
                    }
                  >
                    {signatures.length > 1
                      ? `Add ${KINDS[service].name} signature`
                      : 'Add signature'}
                  </button>
                ))}
              <button type="button" className="button" onClick={() => setWords(null)}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div className="mail" role="group" aria-label="Email">
            <div className="mail-head">
              <h3>{draft.subject}</h3>
              <div className="row">
                {!draft.closed && !draft.tried && edit && (
                  <button
                    type="button"
                    className="button"
                    disabled={locked}
                    onClick={() => {
                      setAsked(null);
                      setWords({ subject: draft.subject, body: draft.body });
                    }}
                  >
                    Edit
                  </button>
                )}
                <button type="button" className="button" disabled={locked} onClick={copy}>
                  {copied === text ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
            <p>{draft.body}</p>
          </div>
        )}
        {!draft.tried && <Said line={status} />}
        {signal && outreach && draft.closed?.as !== 'dismissed' && (
          <OutreachControls project={project} signal={signal} draft={draft} act={outreach} />
        )}
        {!draft.closed &&
          !words &&
          (draft.tried ? (
            <details>
              <summary>More delivery options</summary>
              <Said line={status.slice(-1)} />
              {actions}
            </details>
          ) : (
            actions
          ))}
        {draft.long && !draft.closed && !draft.tried && !words && (
          <p className="note">{TOO_LONG}</p>
        )}
        {asking && (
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
        <p className="hint">{draft.closed ? ending(draft.closed) : FINAL}</p>
      </div>
    </Panel>
  );
}

/** What Signal does and who sends, with the list of the drafts. */
export function Preface({
  connections,
}: {
  /** The mail connections of the user. Without one, no draft can be sent from here. */
  connections: Connection[];
}) {
  return (
    <More title="How a draft is sent">
      <p className="about">{connections.length ? ABOUT_CONNECTED : ABOUT}</p>
    </More>
  );
}
