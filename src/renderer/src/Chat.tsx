// What the screens of the chats share: a conversation, and the field for the next message. How
// they look is in chat.css.
import { useRef, type ReactNode } from 'react';
import type { Chat, Destination, Led } from '../../shared/chat';
import { latestProposal } from '../../shared/feature';
import './chat.css';
import { added, asked, came, drafted, saidAt, unanswered, UNREADABLE } from './chatting';
import type { Screen } from './desk';
import { FeatureCard } from './Feature';
import { Icon } from './Icon';
import { Badge, By, nameOf, Rows, Two } from './Parts';
import { paragraphs } from './planning';
import { to, whoIs } from './route';
import { move, spot, useTyped, without } from './typed';

type Open = Pick<Screen, 'desk' | 'state'>;

/** What a message led to, under the answer to it: a line, what a run added, or a button. */
function Came({
  desk,
  state,
  chat,
  led,
  at,
  beside,
}: Open & { chat: Chat; led: Led; at: string; beside: boolean }) {
  const { project, acts } = desk;
  const { board, signal, forge, beacon } = state.facts;
  const name = nameOf(chat.who);
  const task = (id: number, words: string) => (
    <a href={to(project.name, { on: 'task', id })}>{`${words} task ${id}`}</a>
  );

  if (led.did === 'asks') {
    return (
      <div className="came">
        <button
          type="button"
          className="button"
          disabled={state.doing.chat === chat.id}
          onClick={() => acts.allow(chat.id, at)}
        >
          {asked(led)}
        </button>
        {task(led.task, 'Read')}
      </div>
    );
  }
  if (led.did === 'ran') {
    const closed = (words: string) => (
      <div className="came">
        <span>{words}</span>
        <a href={to(project.name, { on: 'agent', who: whoIs(chat.who) })}>{`Show ${name}`}</a>
      </div>
    );
    if (led.cut) {
      return closed(`The run of ${name} was cut off. GritShip may have been closed meanwhile.`);
    }
    if (!led.ended) {
      return (
        <div className="came">
          <Badge tone="violet">Working</Badge>
          <span>{`${name} runs now`}</span>
        </div>
      );
    }
    const rows =
      chat.who === 'signal'
        ? drafted(signal?.drafts ?? [], led.ended).map((draft) => ({
            key: draft.id,
            href: to(project.name, {
              on: 'drafts',
              tab: draft.closed?.as ?? 'waiting',
              id: draft.id,
            }),
            cells: [<Two title={draft.subject} sub={`Draft for ${draft.site}`} />],
          }))
        : added(board?.tasks ?? [], chat.who, led.ended, led.proposed).map((one) => ({
            key: one.id,
            href: to(project.name, { on: 'task', id: one.id }),
            cells: [<Two title={one.title} sub={`Task ${one.id}, ${one.priority}`} />],
          }));
    if (rows.length) return <Rows cols="minmax(0, 1fr)" items={rows} />;
    return closed(`The run of ${name} ended, and added nothing`);
  }
  const line = came(led, name, chat.who);
  if (!line) return null;
  const works =
    led.did === 'began' &&
    (led.worker === 'beacon' ? beacon?.work?.task === led.task : forge.task === led.task);
  return (
    <div className={line.problem ? 'came problem' : 'came'}>
      {works ? (
        <Badge tone="violet">Working</Badge>
      ) : (
        <Icon name={line.problem ? 'warn' : 'check'} size={14} />
      )}
      <span>{line.text}</span>
      {line.task !== null &&
        board?.tasks.some(({ id }) => id === line.task) &&
        task(line.task, 'Show')}
      {led.did === 'kept' && !beside && (
        // The screen of the chat lists what its agent was told.
        <a href={to(project.name, { on: 'chat', id: chat.id })}>Show directions</a>
      )}
    </div>
  );
}

/**
 * What was said in a chat, the oldest first, with what each message led to. `beside` is true where
 * the directions of the agent stand beside it, so no link leads to them.
 */
export function Talk({
  desk,
  state,
  chat,
  beside = false,
}: Open & { chat: Chat; beside?: boolean }) {
  const name = nameOf(chat.who);
  const latest = latestProposal(chat);
  return (
    <ol className="talk">
      {chat.messages.map((message) => (
        <li key={`${message.by} ${message.at}`}>
          <By who={message.by === 'you' ? 'you' : chat.who} />
          <span className="hint">{saidAt(message.at)}</span>
          {message.by === 'agent' && message.failed ? (
            <p className="problem">{unanswered(name, message.failed)}</p>
          ) : (
            paragraphs(message.text).map((part, n) => <p key={n}>{part}</p>)
          )}
          {message.by === 'agent' && message.led && (
            <Came
              desk={desk}
              state={state}
              chat={chat}
              led={message.led}
              at={message.at}
              beside={beside}
            />
          )}
          {chat.who === 'helm' && message.by === 'agent' && message.proposal && (
            <FeatureCard
              desk={desk}
              state={state}
              chat={chat}
              proposal={message.proposal}
              latest={message.proposal === latest}
            />
          )}
        </li>
      ))}
      {chat.answering && (
        <li>
          <By who={chat.who} />
          <p className="hint">Answers…</p>
        </li>
      )}
    </ol>
  );
}

/**
 * The field for a message and the button that sends it. `goes` is the chat that the message goes
 * on in, or the agent of a new chat. `name` is that agent. With `children` the field is the tall
 * one of the overview, and they stand under it beside the button.
 */
export function Write({
  desk,
  state,
  goes,
  name,
  sent,
  children,
}: Open & {
  goes: Destination;
  name: string;
  /** Called with the number of the chat when a message was taken. */
  sent?: (chat: number) => void;
  children?: ReactNode;
}) {
  const { chats } = state.facts;
  const at = 'chat' in goes ? goes.chat : null;
  // A new chat has one form, whichever agent is chosen for it.
  const draft = spot(desk.project.name, 'chat', at ?? 'new');
  const [words, setWords] = useTyped(draft, '');
  const chat = chats?.chats.find((one) => one.id === at);
  const [plan, setPlan] = useTyped(spot(desk.project.name, 'planning', at ?? 'new'), false);
  const helm = ('who' in goes ? goes.who : chat?.who) === 'helm';
  const planning = helm && (plan || chat?.planning);
  const input = useRef<HTMLTextAreaElement>(null);
  const full =
    chat !== undefined && chats !== null && chat.messages.length >= chats.limits.messages;
  // A message that is on its way, or one that the agent still answers.
  const busy = ('chat' in state.doing && state.doing.chat === at) || chat?.answering === true;
  const off = !chats?.readable || busy || full || !words.trim();
  const said = state.said.chat?.at === at ? state.said.chat.text : null;

  const send = async () => {
    if (off) return;
    const here = location.hash;
    const taken = await desk.acts.tell(planning ? { ...goes, planning: true } : goes, words);
    if (taken === null) return;
    // What was typed since then is the next message.
    setWords(without(words, ''));
    if (planning) setPlan(false);
    // The user can have left for another screen meanwhile. Nothing calls them back.
    if (sent && location.hash === here) {
      if (at === null) move(draft, spot(desk.project.name, 'chat', taken));
      sent(taken);
    }
  };
  const field = (
    <textarea
      ref={input}
      rows={children ? 3 : 1}
      aria-label={`Message to ${name}`}
      placeholder={
        planning
          ? 'Compare feature ideas, choose an option or ask for a proposal'
          : `Ask ${name}, or tell it what to do`
      }
      maxLength={chats?.limits.message}
      value={words}
      onChange={(event) => setWords(event.target.value)}
      onKeyDown={(event) => {
        // As in every chat: Enter sends, and with Shift it begins a new line.
        if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
        event.preventDefault();
        void send();
      }}
    />
  );
  const mode = helm && !chat?.planning && (
    <button
      type="button"
      className="button plan-feature"
      aria-pressed={plan}
      disabled={busy || full}
      onClick={() => {
        setPlan(!plan);
        input.current?.focus();
      }}
    >
      Plan a feature
    </button>
  );
  const button = (
    <button type="submit" className="button primary" disabled={off}>
      Send
    </button>
  );
  const notes = (
    <>
      {planning && (
        <p className="note hint">
          Feature planning · Only approval adds tasks. Start a new chat for direct commands.
        </p>
      )}
      {chats?.readable === false && <p className="note problem">{UNREADABLE}</p>}
      {full && (
        <p className="note">{`This chat has ${chats?.limits.messages} messages, and it takes no more. Start a new chat.`}</p>
      )}
      {said && (
        <p className="note problem" role="alert">
          {said}
        </p>
      )}
    </>
  );

  return (
    <form
      className={children ? 'write' : 'dock'}
      aria-label={`Message to ${name}`}
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      {children ? (
        <>
          {field}
          <div>
            {children}
            {mode}
            {button}
          </div>
          {at === null && helm && !planning && !words && !busy && chats?.readable && (
            <div className="suggestions" role="group" aria-label="Questions for Helm">
              {['What needs my review?', 'What’s in progress?'].map((question) => (
                <button
                  type="button"
                  key={question}
                  onClick={() => {
                    setWords(question);
                    input.current?.focus();
                  }}
                >
                  <Icon name="right" size={14} />
                  {question}
                </button>
              ))}
            </div>
          )}
          {notes}
        </>
      ) : (
        <>
          <div className="bar">
            {field}
            {mode}
            {button}
          </div>
          {notes}
        </>
      )}
    </form>
  );
}
