import { lastOf, titleOf, UNREADABLE } from './chatting';
import type { Screen } from './desk';
import { By, Head, nameOf, Panel, Rows, Two } from './Parts';
import { to } from './route';
import { when } from './telling';

/** Every chat of a project, the one with the newest message first. A row opens its chat. */
export function ChatsScreen({ desk, state }: Screen) {
  const { name } = desk.project;
  const { chats } = state.facts;

  return (
    <>
      <Head title="Chats" sub="What you and the agents wrote to each other.">
        <a className="button primary" href={to(name, { on: 'overview' })}>
          New chat
        </a>
      </Head>
      {chats?.readable === false && <p className="note problem">{UNREADABLE}</p>}
      {chats?.readable && (
        <Panel label="Chats">
          {chats.chats.length ? (
            <Rows
              cols="minmax(0, 1fr) 150px 120px"
              narrow={{ cols: 'minmax(0, 1fr) 120px', hide: [1] }}
              head={['Chat', 'Agent', 'Last message']}
              first={20}
              items={chats.chats.map((chat) => {
                const last = chat.messages.at(-1);
                return {
                  key: chat.id,
                  href: to(name, { on: 'chat', id: chat.id }),
                  cells: [
                    <Two
                      title={titleOf(chat)}
                      sub={lastOf(
                        chat,
                        nameOf(last?.by === 'agent' && last.who ? last.who : chat.who),
                      )}
                    />,
                    <By who={chat.who} />,
                    last ? when(last.at) : '',
                  ],
                };
              })}
            />
          ) : (
            <p className="body note">
              No chat yet. Write to an agent on the overview, and the chat is kept here.
            </p>
          )}
        </Panel>
      )}
    </>
  );
}
