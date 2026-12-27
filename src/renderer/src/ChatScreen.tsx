import { useEffect } from 'react';
import { Talk, Write } from './Chat';
import './chat.css';
import { saidAt, started } from './chatting';
import type { Screen } from './desk';
import { Columns, Head, nameOf, Panel } from './Parts';
import { to, whoIs } from './route';

/** One chat with one agent, and beside it what that agent was told for all its runs. */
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
  const who = whoIs(chat.who);
  const told = chats?.directions?.filter((one) => one.who === who || one.who === 'all') ?? [];
  const began = chat.messages[0]?.at;

  return (
    <>
      <Head title={`Chat with ${called}`} dot={who} back={back} sub={began && started(began)} />
      <Columns
        ratio={[2, 1]}
        wide={
          <Panel label="What was said">
            <Talk desk={desk} state={state} chat={chat} beside />
          </Panel>
        }
        side={
          <Panel title={`Directions for ${called}`}>
            {told.length ? (
              <ul className="kept">
                {told.map((one) => (
                  <li key={one.id}>
                    <div>
                      <p>{one.text}</p>
                      <p className="hint">
                        {one.who === 'all' && 'For all agents, '}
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
