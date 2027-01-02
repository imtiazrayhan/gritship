// What the screens of the chats share: a conversation, and the field for the next message. How
// they look is in chat.css.
import { useRef, useState, type ReactNode } from 'react';
import type { Chat, Destination, Led, Partner } from '../../shared/chat';
import { latestProposal } from '../../shared/feature';
import './chat.css';
import { added, asked, came, drafted, saidAt, unanswered, UNREADABLE } from './chatting';
import type { Screen } from './desk';
import { FeatureCard } from './Feature';
import { Icon } from './Icon';
import { Badge, By, Dot, nameOf, Rows, Two } from './Parts';
import { paragraphs } from './planning';
import { FIVE, to, whoIs } from './route';
import { spot, useTyped, without } from './typed';

type Open = Pick<Screen, 'desk' | 'state'>;

/** Numbers can point only to this project. Text written by an agent never supplies a URL. */
function ReplyText({ desk, state, text }: Open & { text: string }) {
  const [failed, setFailed] = useState(false);
  const name = desk.project.name;
  async function open(number: number) {
    setFailed(!(await window.gritship.sentinel.page(name, number).catch(() => false)));
  }
  const content = (part: string) =>
    part.split(/(\b(?:PR|task|chat) #?[1-9]\d{0,8}\b)/gi).map((piece, i) => {
      if (i % 2 === 0) return piece;
      const id = Number(piece.match(/\d+$/)?.[0]);
      if (/^pr /i.test(piece) && desk.project.repo)
        return (
          <button
            key={i}
            className="chat-ref"
            title="Open on GitHub"
            type="button"
            onClick={() => void open(id)}
          >
            {piece}
          </button>
        );
      if (/^task /i.test(piece) && state.facts.board?.tasks.some((t) => t.id === id))
        return (
          <a key={i} href={to(name, { on: 'task', id })}>
            {piece}
          </a>
        );
      if (/^chat /i.test(piece) && state.facts.chats?.chats.some((c) => c.id === id))
        return (
          <a key={i} href={to(name, { on: 'chat', id })}>
            {piece}
          </a>
        );
      return piece;
    });
  return (
    <>
      {paragraphs(text).map((part, n) => (
        <p key={n}>{content(part)}</p>
      ))}
      {failed && (
        <p className="problem" role="alert">
          Could not open GitHub.
        </p>
      )}
    </>
  );
}

function CopyReply({ text }: { text: string }) {
  const [state, setState] = useState<'Copy reply' | 'Copied' | 'Select the reply to copy it'>(
    'Copy reply',
  );
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState('Copied');
    } catch {
      setState('Select the reply to copy it');
    }
  };
  return (
    <button
      className="copy-reply"
      type="button"
      aria-label={state}
      title={state}
      onClick={() => void copy()}
      onBlur={() => setState('Copy reply')}
    >
      {state === 'Copied' ? (
        <Icon name="check" size={15} />
      ) : state === 'Copy reply' ? (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          width="15"
          height="15"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <rect x="8" y="8" width="13" height="13" rx="2.5" />
          <path d="M15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v9a1 1 0 0 0 1 1h1" />
        </svg>
      ) : (
        state
      )}
    </button>
  );
}

/** What a message led to, under the answer to it: a line, what a run added, or a button. */
function Came({
  desk,
  state,
  chat,
  led,
  at,
  beside,
}: Open & { chat: { id: number; who: Partner }; led: Led; at: string; beside: boolean }) {
  const { project, acts } = desk;
  const { board, signal, forge, beacon } = state.facts;
  const name = nameOf(chat.who);
  const task = (id: number, words: string) => (
    <a href={to(project.name, { on: 'task', id })}>{`${words} task ${id}`}</a>
  );

  if (led.did === 'asks' || led.did === 'suggested') {
    const label =
      led.did === 'asks'
        ? asked(led)
        : {
            task: 'Add task to Work',
            run: `Start ${name}`,
            keep: `Remember for ${name}`,
            'keep for all': 'Remember for this project',
          }[led.what];
    const effect = {
      task: 'Your message becomes a task. Autopilot can assess it later.',
      run: `Run ${name} once on your AI plan using this message.`,
      keep: `Only ${name} will use this message as an instruction in future runs.`,
      'keep for all': 'All agents in this project will use this message in future runs.',
      begin: 'Uses your AI plan and the project’s sharing settings.',
      note: 'Your message will appear as a comment on this task.',
    }[led.what];
    return (
      <div className="came chat-proposal">
        <span>
          {project.name} · {effect}
        </span>
        <button
          type="button"
          className="button"
          disabled={state.doing.chat === chat.id}
          onClick={() => acts.allow(chat.id, at)}
        >
          {label}
        </button>
        {led.did === 'asks' && task(led.task, 'Read')}
        <button
          className="button"
          type="button"
          disabled={state.doing.chat === chat.id}
          onClick={() => acts.allow(chat.id, at, 'dismiss')}
        >
          Dismiss
        </button>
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
  match,
}: Open & { chat: Chat; beside?: boolean; match?: number }) {
  const latest = latestProposal(chat);
  return (
    <ol className="talk">
      {chat.messages.map((message, index) => {
        const who = message.by === 'you' ? 'you' : (message.who ?? chat.who);
        return (
          <li
            key={`${index} ${message.at}`}
            id={'message-' + (index + 1)}
            tabIndex={match === index + 1 ? -1 : undefined}
            className={match === index + 1 ? 'chat-match' : undefined}
          >
            <By who={who} />
            <span className="hint">{saidAt(message.at)}</span>
            {message.by === 'agent' && !message.failed && message.text && (
              <CopyReply text={message.text} />
            )}
            {message.by === 'agent' && message.failed ? (
              <p className="problem">{unanswered(nameOf(who), message.failed)}</p>
            ) : message.by === 'agent' ? (
              <ReplyText desk={desk} state={state} text={message.text} />
            ) : (
              paragraphs(message.text).map((part, n) => <p key={n}>{part}</p>)
            )}
            {message.by === 'agent' && message.led && who !== 'team' && who !== 'you' && (
              <Came
                desk={desk}
                state={state}
                chat={{ id: chat.id, who }}
                led={message.led}
                at={message.at}
                beside={beside}
              />
            )}
            {who === 'helm' && message.by === 'agent' && message.proposal && (
              <FeatureCard
                desk={desk}
                state={state}
                chat={chat}
                proposal={message.proposal}
                latest={message.proposal === latest}
              />
            )}
          </li>
        );
      })}
      {chat.answering && (
        <li role="status">
          <By who={chat.speaking ?? chat.who} />
          <p className="hint">
            {chat.who === 'team' && !chat.speaking ? 'Finding the right agent…' : 'Answers…'}
          </p>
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
  const { chats, agents } = state.facts;
  const at = 'chat' in goes ? goes.chat : null;
  // A new chat has one form, whichever agent is chosen for it.
  const [words, setWords] = useTyped(spot(desk.project.name, 'chat', at ?? 'new'), '');
  const chat = chats?.chats.find((one) => one.id === at);
  const [plan, setPlan] = useTyped(spot(desk.project.name, 'planning', at ?? 'new'), false);
  const who = 'who' in goes ? goes.who : chat?.who;
  const team = who === 'team';
  const canPlan = team || who === 'helm';
  const planning = canPlan && (plan || chat?.planning);
  const input = useRef<HTMLTextAreaElement>(null);
  const full =
    chat !== undefined && chats !== null && chat.messages.length + 2 > chats.limits.messages;
  // A message that is on its way, or one that the agent still answers.
  const busy = ('chat' in state.doing && state.doing.chat === at) || chat?.answering === true;
  const off = !chats?.readable || busy || full || !words.trim();
  const said = state.said.chat?.at === at ? state.said.chat.text : null;
  const partial = team && !busy ? /(?:^|[\s(,])@([^@\n]*)$/u.exec(words)?.[1] : undefined;
  const matches =
    partial === undefined
      ? []
      : [...FIVE.map((id) => ({ id, name: nameOf(id) })), ...(agents?.agents ?? [])].filter((one) =>
          one.name.toLowerCase().startsWith(partial.toLowerCase()),
        );
  const mentions = partial !== undefined && matches.length > 0 && (
    <div className="mentions" role="group" aria-label="Mention an agent">
      {matches.map((one) => (
        <button
          key={one.id}
          type="button"
          onClick={() => {
            setWords(words.slice(0, words.length - partial.length) + one.name + ' ');
            input.current?.focus();
          }}
        >
          <Dot who={one.id} />
          {one.name}
        </button>
      ))}
    </div>
  );

  const send = async () => {
    if (off) return;
    const here = location.hash;
    const taken = await desk.acts.tell(planning ? { ...goes, planning: true } : goes, words);
    if (taken === null) return;
    // What was typed since then is the next message.
    setWords(without(words, ''));
    if (planning) setPlan(false);
    // The user can have left for another screen meanwhile. Nothing calls them back.
    if (location.hash === here) sent?.(taken);
  };
  const field = (
    <textarea
      ref={input}
      rows={children ? 3 : 1}
      aria-label={`Message to ${name}`}
      placeholder={
        planning
          ? 'Compare feature ideas, choose an option or ask for a proposal'
          : team
            ? 'Ask your team or @mention an agent'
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
  const mode = canPlan && !chat?.planning && (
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
          Feature planning with Helm · Only approval adds tasks. Start a new chat for direct
          commands.
        </p>
      )}
      {chats?.readable === false && <p className="note problem">{UNREADABLE}</p>}
      {full && (
        <p className="note">
          {chat.messages.length < chats.limits.messages
            ? 'This chat has no room for another reply. Start a new chat.'
            : `This chat has ${chats.limits.messages} messages, and it takes no more. Start a new chat.`}
        </p>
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
          {mentions}
          <div>
            {children}
            {mode}
            {button}
          </div>
          {at === null && canPlan && !planning && !words && !busy && chats?.readable && (
            <div
              className="suggestions"
              role="group"
              aria-label={team ? 'Questions for the team' : 'Questions for Helm'}
            >
              {[
                'What needs my review?',
                'What’s in progress?',
                'What changed today?',
                ...(desk.project.repo ? ['How many PRs merged today?'] : []),
              ].map((question) => (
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
            {mentions}
            {mode}
            {button}
          </div>
          {notes}
        </>
      )}
    </form>
  );
}
