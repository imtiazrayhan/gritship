import { useEffect } from 'react';
import { Talk, Write } from './Chat';
import './chat.css';
import { saidAt, started } from './chatting';
import type { Screen } from './desk';
import { Columns, Head, nameOf, Panel } from './Parts';
import { to, whoIs } from './route';

/** One chat and the directions that apply to its participants. */
export function ChatScreen({ desk, state, id }: Screen & { id: number }) {
  const { name } = desk.project;
  const { chats } = state.facts;
  const chat = chats?.chats.find((one) => one.id === id);
  const count = chat?.messages.length ?? 0;
  const answering = chat?.answering ?? false;
  // The newest words are at the foot, next to the field. App.tsx puts a new screen at its top
  // first, so this waits for the next frame.
  useEffect(() => {
    if (!count) return;
    const frame = requestAnimationFrame(() =>
      window.scrollTo(0, document.documentElement.scrollHeight),
    );
    return () => cancelAnimationFrame(frame);
  }, [id, count, answering]);
  const back = { href: to(name, { on: 'chats' }), text: 'Chats' };
  // Until the app said what chats there are.
  if (!chat) return <Head title={`Chat ${id}`} back={back} />;

  const called = nameOf(chat.who);
  const who = chat.who === 'team' ? 'team' : whoIs(chat.who);
  const speakers = new Map(
    chat.messages.flatMap((message) =>
      message.by === 'agent' && message.who
        ? [[whoIs(message.who), nameOf(message.who)] as const]
        : [],
    ),
  );
  const told =
    chats?.directions?.filter(
      (one) => one.who === 'all' || (who === 'team' ? speakers.has(one.who) : one.who === who),
    ) ?? [];
  const began = chat.messages[0]?.at;

  return (
    <>
      <Head
        title={who === 'team' ? called : `Chat with ${called}`}
        dot={who}
        back={back}
        sub={began && started(began)}
      />
      <Columns
        ratio={[2, 1]}
        wide={
          <Panel label="What was said">
            <Talk desk={desk} state={state} chat={chat} beside />
          </Panel>
        }
        side={
          <Panel title={who === 'team' ? 'Directions for this team' : `Directions for ${called}`}>
            {told.length ? (
              <ul className="kept">
                {told.map((one) => (
                  <li key={one.id}>
                    <div>
                      <p>{one.text}</p>
                      <p className="hint">
                        {one.who === 'all' && 'For all agents, '}
                        {who === 'team' && one.who !== 'all' && `For ${speakers.get(one.who)}, `}
                        {saidAt(one.at)}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="button"
                      aria-label={`Remove the direction: ${one.text}`}
                      onClick={() => desk.acts.forget(one.id, chat.id)}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="body note">
                {chats?.directions === null
                  ? 'The file directions.json in the folder of this project cannot be read, so the agents work without your directions. Correct the file or move it away.'
                  : who === 'team'
                    ? 'Mention an agent and tell it how to work from now on, or give a direction to all agents.'
                    : `None. Tell ${called} in a chat how to work from now on, and it is kept here.`}
              </p>
            )}
          </Panel>
        }
      />
      <Write key={chat.id} desk={desk} state={state} goes={{ chat: chat.id }} name={called} />
    </>
  );
}
