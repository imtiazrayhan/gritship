import { useEffect, useId, type FormEvent } from 'react';
import { ANSWER, type Listed, type Opened, type Service } from '../../shared/mail';
import type { Line } from './beaconing';
import {
  about,
  ABOUT,
  keyOf,
  NOBODY,
  none,
  READING,
  UNCONNECTED,
  unlisted,
  unopened,
  whom,
} from './conversing';
import type { Screen } from './desk';
// How the list and the open conversation stand beside each other is the layout of the drafts.
import './drafts.css';
import './mailbox.css';
import { KINDS } from './mailing';
import { Columns, Head, More, Panel, Rows, Said, Two } from './Parts';
import { moment } from './planning';
import { to } from './route';
import { spot, useTyped, without } from './typed';

const SERVICES = ['gmail', 'resend'] as const satisfies readonly Service[];

/** The conversations of one connection, or why it shows none. Strangers wrote every word of a row. */
function Listing({
  service,
  listed,
  open,
  href,
}: {
  service: Service;
  listed: Listed;
  /** The number of the conversation that is open beside the list, when it is one of this service. */
  open: string | null;
  href: (id: string) => string;
}) {
  return (
    <Panel title={KINDS[service].name}>
      {!listed.ok ? (
        <p className="body note problem">{unlisted(service, listed.why)}</p>
      ) : listed.conversations.length > 0 ? (
        <Rows
          head={['From', 'Newest mail']}
          cols="minmax(0, 1fr) 190px"
          narrow={{ cols: 'minmax(0, 1fr)', hide: [1] }}
          first={10}
          items={listed.conversations.map((one) => ({
            key: one.id,
            href: href(one.id),
            on: one.id === open,
            cells: [<Two key="who" title={whom(one)} sub={about(one.subject)} />, moment(one.date)],
          }))}
        />
      ) : (
        <p className="body note">{none(service)}</p>
      )}
    </Panel>
  );
}

/**
 * The form for an answer. The user reads above the button from which address it goes and to
 * which one, and one press sends it. It empties when the answer went out.
 */
function Answer({
  at,
  from,
  to,
  busy,
  said,
  send,
}: {
  /** Where what is typed is kept. */
  at: string;
  from: string;
  to: string;
  /** An answer in this conversation is on its way. */
  busy: boolean;
  said: Line | undefined;
  send: (text: string) => Promise<boolean>;
}) {
  const id = useId();
  const [words, setWords] = useTyped(at, '');
  const go = async (event: FormEvent) => {
    event.preventDefault();
    if (await send(words)) setWords(without(words, ''));
  };
  return (
    <form className="body words" onSubmit={(event) => void go(event)}>
      <label htmlFor={id}>Your answer</label>
      <textarea
        id={id}
        rows={5}
        maxLength={ANSWER}
        value={words}
        onChange={(event) => setWords(event.target.value)}
      />
      <p className="hint">{`It goes from ${from} to ${to}, as plain text.`}</p>
      <Said line={said} />
      <div className="row">
        <button type="submit" className="button primary" disabled={busy || !words.trim()}>
          Send answer
        </button>
      </div>
    </form>
  );
}

/**
 * One conversation: its mails, the oldest first, and the form for an answer. Whoever wrote a mail
 * chose its words, so each is shown as text only, and nothing in it is a link.
 */
export function Talk({
  at,
  service,
  opened,
  show,
  busy,
  said,
  send,
}: {
  /** Where the answer is kept while it is typed. */
  at: string;
  service: Service;
  /** Not there until the app answered. */
  opened: Opened | undefined;
  /** Opens the conversation at its service. Not there for a service that GritShip has no address for. */
  show: (() => void) | undefined;
  /** An answer in this conversation is on its way. */
  busy: boolean;
  /** What came of the last answer here. */
  said: Line | undefined;
  /** Sends an answer to the address that is given, which is the one that this screen shows. */
  send: (to: string, text: string) => Promise<boolean>;
}) {
  const there = show && (
    <button type="button" className="button" onClick={show}>
      Open in {KINDS[service].name}
    </button>
  );
  if (!opened) {
    return (
      <Panel label="Conversation">
        <p className="body note">{READING}</p>
      </Panel>
    );
  }
  if (!opened.ok) {
    return (
      <Panel label="Conversation">
        <p className="body note problem">{unopened(service, opened.why)}</p>
      </Panel>
    );
  }
  return (
    <Panel title={about(opened.subject)} right={there}>
      <ol className="body talk">
        {opened.messages.map((message, n) => (
          <li key={n} className={message.own ? 'own' : undefined}>
            <p className="from">
              <span>{message.own ? 'You' : whom(message)}</span>
              {!message.own && message.name && message.address && (
                <span className="hint">{message.address}</span>
              )}
              <span className="hint">{moment(message.date)}</span>
            </p>
            <p className="text">{message.text}</p>
          </li>
        ))}
      </ol>
      {opened.to === null ? (
        <p className="body note">{NOBODY}</p>
      ) : (
        <Answer
          at={at}
          from={opened.from}
          to={opened.to}
          busy={busy}
          said={said}
          send={(text) => send(opened.to ?? '', text)}
        />
      )}
    </Panel>
  );
}

/**
 * The Mailbox of a project: the conversations in the mail of the user that name it, and one of
 * them open. `talk` is the open one, or null. The mail is read when the screen opens and when the
 * user asks for it, and the page shows what it read last until the answer is there.
 */
export function MailboxScreen({
  desk,
  state,
  talk,
}: Screen & { talk: { service: Service; id: string } | null }) {
  const { acts, project } = desk;
  const box = state.mailbox;
  const reading = state.doing.mailbox === true;
  const key = talk && keyOf(talk.service, talk.id);

  // The app keeps no mail, so what shows is as old as the last look. Each visit is a new one.
  useEffect(() => acts.mailbox(), [acts]);
  useEffect(() => {
    if (talk) acts.talk(talk.service, talk.id);
  }, [acts, key]);

  const connected = SERVICES.filter((service) => box?.[service]);
  const lists = connected.map((service) => (
    <Listing
      key={service}
      service={service}
      listed={box?.[service] ?? { ok: true, conversations: [] }}
      open={talk?.service === service ? talk.id : null}
      href={(id) => to(project.name, { on: 'mailbox', talk: { service, id } })}
    />
  ));
  const fault = state.said.mailbox;
  // A conversation that is open can have a new mail too.
  const check = () => {
    acts.mailbox();
    if (talk) acts.talk(talk.service, talk.id);
  };

  return (
    <>
      <Head title="Mailbox" sub="The mail that names this product.">
        {/* Without a mail connection there is nothing to check. */}
        {(!box || connected.length > 0) && (
          <button type="button" className="button" disabled={reading} onClick={check}>
            Check for new mail
          </button>
        )}
      </Head>
      <Said
        line={
          fault
            ? { text: fault, problem: true }
            : reading && !box
              ? { text: READING, problem: false }
              : null
        }
      />
      {box && connected.length === 0 && (
        <p className="note">
          {UNCONNECTED} <a href={to(project.name, { on: 'settings' })}>Open Settings</a>
        </p>
      )}
      {connected.length > 0 && (
        <div className="mailbox">
          {talk && key ? (
            <Columns
              ratio={[2, 3]}
              wide={lists}
              side={
                <Talk
                  // What was read of one conversation is not shown for the next.
                  key={key}
                  at={spot(project.name, 'answer', key)}
                  service={talk.service}
                  opened={state.talks?.[key]}
                  // Gmail has an address for one conversation. Nobody here knows one of Resend.
                  show={
                    talk.service === 'gmail' ? () => acts.show(talk.service, talk.id) : undefined
                  }
                  busy={state.doing.reply === key}
                  said={state.replies?.[key]}
                  send={(to, text) => acts.reply(talk.service, talk.id, to, text)}
                />
              }
            />
          ) : (
            lists
          )}
        </div>
      )}
      <More title="What the Mailbox reads">
        {ABOUT.map((words) => (
          <p key={words} className="about">
            {words}
          </p>
        ))}
      </More>
    </>
  );
}
