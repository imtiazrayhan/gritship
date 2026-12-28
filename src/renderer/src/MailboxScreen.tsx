import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { linkedTask, liveFix } from '../../shared/inbox';
import {
  ANSWER,
  INSTRUCTIONS,
  type Drafted,
  type Listed,
  type Opened,
  type Service,
  type Writing,
} from '../../shared/mail';
import type { Line } from './beaconing';
import {
  about,
  ABOUT,
  keyOf,
  NOBODY,
  none,
  READING,
  UNCONNECTED,
  undrafted,
  unlisted,
  unopened,
  whom,
} from './conversing';
import type { Screen } from './desk';
import { InboxSettings, ThreadTools } from './InboxTools';
import { markOf, rowsFor, VIEWS, type View } from './inboxView';
// How the list and the open conversation stand beside each other is the layout of the drafts.
import './drafts.css';
import './mailbox.css';
import { KINDS } from './mailing';
import { Badge, Columns, Head, More, Panel, Paragraphs, Rows, Said, Two } from './Parts';
import { moment } from './planning';
import { SERVICES, to } from './route';
import { spot, useTyped, without } from './typed';

/** The conversations of one connection, or why it shows none. Strangers wrote every word of a row. */
function Listing({
  service,
  listed,
  rows,
  open,
  href,
}: {
  service: Service;
  listed: Listed;
  rows: ReturnType<typeof rowsFor>;
  /** The number of the conversation that is open beside the list, when it is one of this service. */
  open: string | null;
  href: (id: string) => string;
}) {
  return (
    <Panel title={KINDS[service].name}>
      {!listed.ok ? (
        <p className="body note problem">{unlisted(service, listed.why)}</p>
      ) : rows.length > 0 ? (
        <Rows
          head={['Conversation', 'Newest mail']}
          cols="minmax(0, 1fr) 220px"
          narrow={{ cols: 'minmax(0, 1fr)', hide: [1] }}
          first={10}
          items={rows.map(({ one, date, unread, badge }) => ({
            key: one.id,
            href: href(one.id),
            on: one.id === open,
            cells: [
              <Two
                title={
                  <>
                    {unread && <span className="mail-dot" role="img" aria-label="Unread" />}
                    {whom(one)}
                    {badge && <Badge tone="grey">{badge}</Badge>}
                  </>
                }
                sub={about(one.subject)}
              />,
              moment(date),
            ],
          }))}
        />
      ) : (
        <p className="body note">
          {listed.conversations.length ? 'No conversations match this view.' : none(service)}
        </p>
      )}
    </Panel>
  );
}

type AnswerSpot = (field: string, from: string, to: string) => string;
type DraftReply = (request?: Writing) => Promise<Drafted | null>;

const rewrites = [
  ['shorter', 'Shorter'],
  ['friendlier', 'Friendlier'],
  ['professional', 'More professional'],
] as const;

/**
 * The form for an answer. The user reads above the button from which address it goes and to
 * which one, and one press sends it. It empties when the answer went out.
 */
function Answer({
  at,
  service,
  from,
  to,
  busy,
  said,
  draft,
  signature = '',
  shipped,
  send,
}: {
  /** Where what is typed is kept. */
  at: AnswerSpot;
  service: Service;
  from: string;
  to: string;
  /** An answer in this conversation is on its way. */
  busy: boolean;
  said: Line | undefined;
  draft: DraftReply;
  signature?: string;
  shipped?: number;
  send: (text: string) => Promise<boolean>;
}) {
  const id = useId();
  const [words, setWords] = useTyped(at('answer', from, to), '');
  const [instructions, setInstructions] = useTyped(at('reply instructions', from, to), '');
  const [status, setStatus] = useTyped<(Line & { preview?: boolean }) | null>(
    at('reply draft', from, to),
    null,
  );
  const drafting = status && !status.problem && !status.preview;
  // A signature added here stays on the Mac during a rewrite.
  const ending = signature.trim();
  const signed = ending && (words.trim() === ending || words.trimEnd().endsWith('\n' + ending));
  const original = signed ? words.trimEnd().slice(0, -ending.length).trimEnd() : words.trim();
  const sign = (value: string) => value.trimEnd() + '\n\n' + ending;
  const suggest = async (request: Exclude<Writing, { kind: 'summary' }>) => {
    const rewrite = 'text' in request;
    const pending = { text: rewrite ? 'Rewriting…' : 'Drafting…', problem: false };
    setStatus(pending);
    const did = instructions.trim()
      ? await draft({ ...request, instructions: instructions.trim() })
      : request.kind === 'reply'
        ? await draft()
        : await draft(request);
    // Even an edit that left the box empty takes precedence over a late suggestion.
    setStatus((now) => {
      if (now !== pending) return now;
      if (!did) return null;
      if (!did.ok) return { text: undrafted(service, did.why), problem: true };
      const text = signed ? sign(did.text) : did.text;
      if (text.length > ANSWER)
        return {
          text: 'The rewrite is too long with your signature. Try a shorter version.',
          problem: true,
        };
      setInstructions('');
      if (rewrite) return { text, problem: false, preview: true };
      setWords(did.text);
      return null;
    });
  };
  const go = async (event: FormEvent) => {
    event.preventDefault();
    if (await send(words)) setWords(without(words, ''));
    else return;
    setInstructions(without(instructions, ''));
    setStatus(without(status, null));
  };
  return (
    <form className="body words" onSubmit={(event) => void go(event)}>
      <label htmlFor={id}>Your answer</label>
      <textarea
        id={id}
        rows={5}
        maxLength={ANSWER}
        value={words}
        onChange={(event) => {
          setStatus(null);
          setWords(event.target.value);
        }}
      />
      <p className="hint">{`It goes from ${from} to ${to}, as plain text.`}</p>
      <More title={instructions.trim() ? 'Edit reply instructions' : 'Add reply instructions'}>
        <textarea
          aria-label="Reply instructions"
          placeholder="Offer a free account and ask how they plan to use it."
          rows={2}
          maxLength={INSTRUCTIONS}
          value={instructions}
          onChange={(event) => {
            setStatus(null);
            setInstructions(event.target.value);
          }}
        />
      </More>
      <p className="hint" id={`${id}-draft`} role="status">
        {words
          ? 'Rewriting shares your answer, instructions, recent mail and project details with your AI provider. Review the text before sending.'
          : 'Drafting shares recent mail, project details and any instructions with your AI provider.'}
      </p>
      {status?.preview ? (
        <div className="words" role="status">
          <h3>Suggested rewrite</h3>
          <p style={{ whiteSpace: 'pre-wrap' }}>{status.text}</p>
          <div className="row">
            <button
              type="button"
              className="button"
              onClick={() => {
                setWords(status.text);
                setStatus(null);
              }}
            >
              Use rewrite
            </button>
            <button type="button" className="button" onClick={() => setStatus(null)}>
              Keep original
            </button>
          </div>
        </div>
      ) : (
        original && (
          <div className="row" role="group" aria-label="Rewrite your answer">
            {rewrites.map(([kind, label]) => (
              <button
                key={kind}
                type="button"
                className="button"
                disabled={busy || !!drafting}
                aria-describedby={`${id}-draft`}
                onClick={() => void suggest({ kind, text: original })}
              >
                {label}
              </button>
            ))}
          </div>
        )
      )}
      <Said line={status?.problem ? status : null} />
      <Said line={said} />
      <div className="row">
        <button
          type="button"
          className="button"
          aria-describedby={`${id}-draft`}
          disabled={busy || drafting || !!words}
          onClick={() => void suggest({ kind: 'reply' })}
        >
          {drafting ? status.text : 'Draft reply'}
        </button>
        {shipped !== undefined && !words && (
          <button
            type="button"
            className="button"
            aria-describedby={`${id}-draft`}
            disabled={busy || !!drafting}
            onClick={() => void suggest({ kind: 'shipped', task: shipped })}
          >
            Draft fix update
          </button>
        )}
        {ending && original && !signed && !status?.preview && (
          <button
            type="button"
            className="button"
            disabled={busy || !!drafting || sign(words).length > ANSWER}
            onClick={() => setWords(sign(words))}
          >
            Add signature
          </button>
        )}
        <button
          type="submit"
          className="button primary"
          disabled={busy || !!drafting || status?.preview || !words.trim()}
        >
          Send answer
        </button>
      </div>
    </form>
  );
}

/** A summary and its suggested next step never enter the reply form. */
function Summary({
  at,
  service,
  opened,
  draft,
}: {
  at: AnswerSpot;
  service: Service;
  opened: Extract<Opened, { ok: true }>;
  draft: DraftReply;
}) {
  const id = useId();
  const version = opened.messages.map(({ date }) => date).join('/');
  const [last, setLast] = useTyped<{ version: string; result?: Drafted } | null>(
    at('summary', opened.from, opened.to ?? ''),
    null,
  );
  const current = last?.version === version ? last : null;
  const result = current?.result;
  const summarize = async () => {
    const pending = { version };
    setLast(pending);
    const did = await draft({ kind: 'summary' });
    setLast((now) => (now !== pending ? now : did ? { version, result: did } : null));
  };
  return (
    <div className="body" aria-live="polite">
      {result?.ok ? (
        <>
          <h3>Conversation summary</h3>
          <p>{result.text}</p>
          <h3>Suggested next step</h3>
          <p>{result.action}</p>
          <div className="row">
            <button type="button" className="button" onClick={() => setLast(null)}>
              Dismiss summary
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="row">
            <button
              type="button"
              className="button"
              aria-describedby={id}
              disabled={!!current && !result}
              onClick={() => void summarize()}
            >
              {current && !result ? 'Summarizing…' : 'Summarize'}
            </button>
            <span className="hint" id={id}>
              Shares excerpts of the displayed mail with your AI provider.
            </span>
          </div>
          {result && <p className="note problem">{undrafted(service, result.why)}</p>}
        </>
      )}
    </div>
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
  draft,
  shipped,
  signature,
  children,
  send,
}: {
  /** Where the answer is kept while it is typed. */
  at: AnswerSpot;
  service: Service;
  /** Not there until the app answered. */
  opened: Opened | undefined;
  /** Opens the conversation at its service. Not there for a service that GritShip has no address for. */
  show: (() => void) | undefined;
  /** An answer in this conversation is on its way. */
  busy: boolean;
  /** What came of the last answer here. */
  said: Line | undefined;
  draft: DraftReply;
  shipped?: number;
  signature?: string;
  children?: ReactNode;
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
      {opened.messages.length > 0 && (
        <Summary at={at} service={service} opened={opened} draft={draft} />
      )}
      <ol className="body mails">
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
      {children}
      {opened.to === null ? (
        <p className="body note">{NOBODY}</p>
      ) : (
        <Answer
          at={at}
          service={service}
          from={opened.from}
          to={opened.to}
          busy={busy}
          said={said}
          draft={draft}
          signature={signature}
          shipped={shipped}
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
  const [view, setView] = useState<View>('All');
  const [query, setQuery] = useState('');
  const opened = key ? state.talks?.[key] : undefined;
  const account = state.facts.mail?.find((c) => c.service === talk?.service);
  const mark = talk ? markOf(state, talk.service, talk.id) : undefined;
  const task = linkedTask(mark, state.facts.board?.tasks ?? []);
  const list = talk && box?.[talk.service];
  const row = list?.ok ? list.conversations.find((c) => c.id === talk?.id) : undefined;

  // A window receives only the project name when a check finds new mail.
  useEffect(() => acts.mailbox(), [acts]);
  useEffect(() => {
    if (talk) acts.talk(talk.service, talk.id);
  }, [acts, key]);
  useEffect(
    () =>
      acts.onMail(() => {
        acts.mailbox();
        if (talk) acts.talk(talk.service, talk.id);
      }),
    [acts, key],
  );

  const connected = SERVICES.filter((service) => box?.[service]);
  const lists = connected.map((service) => {
    const listed = box?.[service];
    if (!listed) return null;
    return (
      <Listing
        key={service}
        service={service}
        listed={listed}
        rows={listed.ok ? rowsFor(state, service, listed.conversations, view, query) : []}
        open={talk?.service === service ? talk.id : null}
        href={(id) => to(project.name, { on: 'mailbox', talk: { service, id } })}
      />
    );
  });
  const fault = state.said.mailbox;
  // A conversation that is open can have a new mail too.
  const check = () => {
    acts.mailbox();
    if (talk) acts.talk(talk.service, talk.id);
  };

  return (
    <>
      <Head title="Mailbox" sub="Project conversations and outreach replies">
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
          {UNCONNECTED}{' '}
          <a href={to(project.name, { on: 'settings', tab: 'connections' })}>Open Settings</a>
        </p>
      )}
      {connected.length > 0 && (
        <div className="mailbox">
          <div className="filters">
            <div className="mail-views" role="group" aria-label="Mailbox view">
              {VIEWS.map((v) => (
                <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>
                  {v}
                </button>
              ))}
            </div>
            <input
              type="search"
              value={query}
              aria-label="Search sender or subject"
              placeholder="Search sender or subject"
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {talk && key ? (
            <Columns
              ratio={[2, 3]}
              wide={lists}
              side={
                <Talk
                  // What was read of one conversation is not shown for the next.
                  key={key + (account?.added ?? '')}
                  at={(field, from, to) =>
                    spot(project.name, field, key, account?.added ?? '', from, to)
                  }
                  service={talk.service}
                  opened={opened}
                  signature={account?.signature}
                  shipped={task && liveFix(task) ? task.id : undefined}
                  // Gmail has an address for one conversation. Nobody here knows one of Resend.
                  show={
                    talk.service === 'gmail' ? () => acts.show(talk.service, talk.id) : undefined
                  }
                  busy={state.doing.reply === key}
                  said={state.replies?.[key]}
                  draft={(request) =>
                    request
                      ? acts.draftReply(talk.service, talk.id, request)
                      : acts.draftReply(talk.service, talk.id)
                  }
                  send={(to, text) => acts.reply(talk.service, talk.id, to, text)}
                >
                  {account && opened?.ok && account.address === opened.from && state.inbox && (
                    <ThreadTools
                      project={project.name}
                      state={state}
                      acts={acts}
                      reference={{ ...talk, account: account.added }}
                      opened={opened}
                      row={row}
                      mark={mark}
                    />
                  )}
                </Talk>
              }
            />
          ) : (
            lists
          )}
        </div>
      )}
      {state.inbox && <InboxSettings saved={state.inbox} change={acts.changeInbox} />}
      {state.inbox === null && (
        <p className="note problem">
          Could not read Mailbox settings. Local marks and task links are unavailable.
        </p>
      )}
      <More title="What the Mailbox reads">
        <Paragraphs texts={ABOUT} />
      </More>
    </>
  );
}
