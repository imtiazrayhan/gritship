import { Ask } from './Ask';
import { useState } from 'react';
import { lastOf, titleOf, UNREADABLE } from './chatting';
import type { Screen } from './desk';
import { Icon } from './Icon';
import { By, Head, nameOf, Panel, Rows, Two } from './Parts';
import { hashOf, to, type Who } from './route';
import { when } from './telling';
import './chat.css';

/** Every chat of a project, the one with the newest message first. A row opens its chat. */
export function ChatsScreen({ desk, state, ai, agent }: Screen & { agent?: Who }) {
  const { name } = desk.project;
  const { chats } = state.facts;
  const [search, setSearch] = useState('');
  const key = search.trim().replace(/\s+/g, ' ').toLowerCase();
  // A link contains the position alone. Search terms can contain private project details.
  const hits = key
    ? (chats?.chats
        .flatMap((chat) =>
          chat.messages.flatMap((message, index) => {
            const who = message.by === 'you' ? 'you' : (message.who ?? chat.who);
            const text = message.text.replace(/\s+/g, ' ');
            const at = text.toLowerCase().indexOf(key);
            if (at < 0 && !nameOf(who).toLowerCase().includes(key)) return [];
            const left = Math.max(0, at - 34);
            const snippet =
              at < 0 ? (
                text
              ) : (
                <>
                  {left > 0 && '…'}
                  {text.slice(left, at)}
                  <mark>{text.slice(at, at + key.length)}</mark>
                  {text.slice(at + key.length)}
                </>
              );
            return [
              {
                key: chat.id + '-' + index,
                at: message.at,
                href: to(name, { on: 'chat', id: chat.id, message: index + 1 }),
                cells: [
                  <Two title={snippet} sub={`Chat ${chat.id} · ${titleOf(chat)}`} />,
                  <By who={who} />,
                  when(message.at),
                ],
              },
            ];
          }),
        )
        .sort((a, b) => b.at.localeCompare(a.at)) ?? [])
    : [];

  return (
    <>
      <Head title="Ask" sub="Ask a question, plan a feature or find a past conversation." />
      {chats?.readable &&
        (ai?.models === null ? (
          <p className="note">
            <a href={hashOf({ at: 'tools' })}>Connect an AI tool</a> to start a conversation.
          </p>
        ) : (
          <div className="ask-page">
            <Ask desk={desk} state={state} chat={null} direct agent={agent} />
            <p className="hint">
              You’ll confirm before an agent starts work, changes a task or saves instructions. Use
              Plan a feature to work through an idea.
            </p>
          </div>
        ))}
      {chats?.readable === false && <p className="note problem">{UNREADABLE}</p>}
      {chats?.readable && (
        <Panel label="Chats">
          {!!chats.chats.length && (
            <div className="chat-find">
              <label>
                <Icon name="search" size={16} />
                <input
                  type="search"
                  aria-label="Search messages and agents"
                  placeholder="Search messages and agents"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
              <span className="hint" role="status">
                {key
                  ? `${hits.length} matching ${hits.length === 1 ? 'message' : 'messages'}`
                  : `${chats.chats.length} ${chats.chats.length === 1 ? 'chat' : 'chats'}`}
              </span>
            </div>
          )}
          {key ? (
            hits.length ? (
              <Rows
                key={key}
                cols="minmax(0, 1fr) 150px 120px"
                narrow={{ cols: 'minmax(0, 1fr) 120px', hide: [1] }}
                head={['Message', 'Author', 'Sent']}
                first={20}
                items={hits}
              />
            ) : (
              <p className="body note">
                Try a different word or agent name.{' '}
                <button type="button" className="button" onClick={() => setSearch('')}>
                  Clear search
                </button>
              </p>
            )
          ) : chats.chats.length ? (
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
            <p className="body note">Your conversations will appear here.</p>
          )}
        </Panel>
      )}
    </>
  );
}
