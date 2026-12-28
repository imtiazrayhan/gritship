import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Entry } from '../../shared/activity';
import { dayOf, linesOf } from './counting';
import type { Facts, Screen } from './desk';
import './overview.css';
import { Badge, By, Head, nameOf, Panel, Picker, Rows, Said } from './Parts';
import { clock } from './planning';
import { FIVE, to, whoIs, type Who } from './route';
import { has } from './search';
import { faults, narrowed, owns } from './surveying';
import { day, line } from './telling';

/** How many lines show at first, and how many more after each press. */
const PAGE = 50;

const status = {
  pending: 'Pending',
  delivered: 'Delivered',
  used: 'Used',
  skipped: 'Skipped',
  expired: 'Expired',
};

/** Whose lines are shown. Each choice is an address, so it is a link. */
function Filter({
  name,
  who,
  all,
}: {
  /** The name of the project. */
  name: string;
  who: Who | null;
  all: readonly { who: Who | null; name: string }[];
}) {
  return (
    <Picker
      label="Show the lines of"
      chosen={called(who, all)}
      items={all.map((one) => ({
        key: one.who ?? 'all',
        text: one.name,
        href: to(name, { on: 'activity', who: one.who }),
        on: one.who === who,
        ...(one.who !== null ? { dot: one.who } : {}),
      }))}
    />
  );
}

const called = (who: Who | null, all: readonly { who: Who | null; name: string }[]) =>
  all.find((one) => one.who === who)?.name ?? `Agent ${who}`;

/** The lines that have every word of a query in what they say, their agent, or their task. */
export function matching(log: readonly Entry[], query: string, facts: Facts): Entry[] {
  return log.filter((entry) => {
    const { text, place } = line(entry, facts);
    const id = place?.on === 'task' ? place.id : null;
    const title = facts.board?.tasks.find((one) => one.id === id)?.title ?? '';
    const state = entry.did === 'note' ? status[entry.status] : '';
    return has(
      `${text} ${nameOf(entry.who)} ${id === null ? '' : `Task ${id}`} ${title} ${state}`,
      query,
    );
  });
}

/** The lines of the log under the day of each. */
function Days({ desk, state, log }: Pick<Screen, 'desk' | 'state'> & { log: readonly Entry[] }) {
  const [shown, setShown] = useState(PAGE);
  const list = useRef<HTMLDivElement>(null);
  const days: Entry[][] = [];
  for (const entry of log.slice(0, shown)) {
    const last = days.at(-1);
    if (last?.[0] && dayOf(last[0].at) === dayOf(entry.at)) last.push(entry);
    else days.push([entry]);
  }

  const more = () => {
    flushSync(() => setShown(shown + PAGE));
    // The button can be gone now. Without this the next Tab would begin at the top of the page.
    [...(list.current?.querySelectorAll('li') ?? [])]
      .slice(shown)
      .map((row) => row.querySelector('a'))
      .find(Boolean)
      ?.focus();
  };

  return (
    <div className="days" ref={list}>
      {days.map((entries, n) => (
        <Panel key={dayOf(entries[0]?.at ?? '')} title={day(entries[0]?.at ?? '')}>
          <Rows
            cols="52px 100px minmax(0, 1fr) 80px"
            first={entries.length}
            items={entries.map((entry) => {
              const { text, place } = line(entry, state.facts);
              return {
                key:
                  entry.did === 'note'
                    ? entry.id
                    : `${entry.at} ${entry.did} ${'task' in entry ? entry.task : whoIs(entry.who)}`,
                href: place ? to(desk.project.name, place) : undefined,
                cells: [
                  <span className="about">{clock(entry.at)}</span>,
                  <By who={entry.who} />,
                  text,
                  entry.did === 'note' ? (
                    <Badge tone="grey">{status[entry.status]}</Badge>
                  ) : (
                    place?.on === 'task' && <span className="about">{`Task ${place.id}`}</span>
                  ),
                ],
              };
            })}
          />
          {n === days.length - 1 && log.length > shown && (
            <button type="button" className="foot" onClick={more}>
              Show more
            </button>
          )}
        </Panel>
      ))}
    </div>
  );
}

/** What the agents did, day by day. `who` is the one whose lines are shown, or null for all. */
export function ActivityScreen({ desk, state, who }: Screen & { who: Who | null }) {
  const { log, agents } = state.facts;
  const [query, setQuery] = useState('');
  const all: { who: Who | null; name: string }[] = [
    { who: null, name: 'Everyone' },
    ...FIVE.map((one) => ({ who: one, name: nameOf(one) })),
    ...owns(state.facts).map(({ id, name }) => ({ who: id, name })),
  ];
  const lines = who === null ? (log ?? []) : linesOf(log, who, agents);
  const shown = matching(lines, query, state.facts);

  return (
    <>
      <Head title="Activity" sub="Everything the team did in this project.">
        <Filter name={desk.project.name} who={who} all={all} />
      </Head>
      <Said line={faults(state, ['log'])} />
      {lines.length > 0 && (
        <div className="filters">
          <input
            type="search"
            aria-label="Search the activity"
            placeholder="Search by word, agent, or task…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      )}
      {shown.length > 0 ? (
        // Another agent, or another search, begins with its first lines.
        <Days key={`${who ?? 'all'} ${query}`} desk={desk} state={state} log={shown} />
      ) : (
        log && (
          <Panel label="Activity">
            <p className="body note" role="status">
              {lines.length > 0
                ? 'No line matches this search.'
                : narrowed(who === null ? null : called(who, all))}
            </p>
          </Panel>
        )
      )}
    </>
  );
}
