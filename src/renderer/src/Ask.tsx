// The chat of the overview, one card: what was said in the chat that is open, and under it the
// field for the next message. Without a chat the card begins a new one with the agent that is
// chosen. How it looks is in chat.css.
import { Talk, Write } from './Chat';
import type { Screen } from './desk';
import { By, nameOf, Picker } from './Parts';
import { FIVE, to, type Who } from './route';

export function Ask({
  desk,
  state,
  chat: open,
  agent,
  direct = false,
}: Pick<Screen, 'desk' | 'state'> & {
  /** The number of the chat that is open, or null. */
  chat: number | null;
  direct?: boolean;
  /** The agent that a new chat is with. */
  agent?: Who;
}) {
  const { name } = desk.project;
  const { chats, agents } = state.facts;
  const chat = chats?.chats.find((one) => one.id === open);
  const team = { who: 'team' as const, name: nameOf('team') };
  const all: { who: Who | 'team'; name: string }[] = [
    team,
    ...FIVE.map((who) => ({ who, name: nameOf(who) })),
    ...(agents?.agents ?? []).map(({ id, name: called }) => ({ who: id, name: called })),
  ];
  const chosen = all.find((one) => one.who === agent) ?? team;

  return (
    <section className="ask" aria-label="Chat">
      {chat && (
        <div className="past">
          <Talk desk={desk} state={state} chat={chat} />
        </div>
      )}
      {chat ? (
        // Another chat begins with nothing that was typed in the last one.
        <Write
          key={chat.id}
          desk={desk}
          state={state}
          goes={{ chat: chat.id }}
          name={nameOf(chat.who)}
        >
          <By who={chat.who} />
          <a href={to(name, { on: 'chat', id: chat.id })}>Open chat</a>
          <a href={to(name, { on: 'overview' })}>New chat</a>
        </Write>
      ) : (
        <Write
          key="new"
          desk={desk}
          state={state}
          goes={{ who: chosen.who }}
          name={chosen.name}
          // The conversation on Today stays in its card. Ask opens the full thread.
          sent={(taken) => {
            location.hash = to(
              name,
              direct ? { on: 'chat', id: taken } : { on: 'overview', chat: taken },
            );
          }}
        >
          <Picker
            label="The message goes to"
            chosen={chosen.name}
            dot={chosen.who}
            items={all.map((one) => ({
              key: one.who,
              text: one.name,
              href: to(name, {
                on: direct ? 'chats' : 'overview',
                agent: one.who === 'team' ? undefined : one.who,
              }),
              on: one.who === chosen.who,
              dot: one.who,
            }))}
          />
        </Write>
      )}
    </section>
  );
}
