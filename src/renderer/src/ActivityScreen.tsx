import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Entry } from '../../shared/activity';
import { dayOf, linesOf } from './counting';
import type { Screen } from './desk';
import './overview.css';
import { By, Dot, Head, nameOf, Panel, Rows, Said } from './Parts';
import { clock } from './planning';
import { FIVE, to, whoIs, type Who } from './route';
import { faults, narrowed, owns } from './surveying';
import { day, line } from './telling';

/** How many lines show at first, and how many more after each press. */
const PAGE = 50;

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
  const box = useRef<HTMLDetailsElement>(null);
  const shut = (focus: boolean) => {
    if (!box.current?.open) return;
    box.current.open = false;
    // What had the focus is hidden now.
    if (focus) box.current.querySelector('summary')?.focus();
  };

  return (
    <details
      className="pick"
      ref={box}
      onKeyDown={(event) => event.key === 'Escape' && shut(true)}
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && shut(false)}
    >
      <summary className="button" aria-label={`Show the lines of: ${called(who, all)}`}>
        {called(who, all)} <span aria-hidden="true">▾</span>
      </summary>
      <div>
        {all.map((one) => (
          <a
            key={one.who ?? 'all'}
            href={to(name, { on: 'activity', who: one.who })}
            aria-current={one.who === who ? 'true' : undefined}
            onClick={() => shut(true)}
          >
            {one.who !== null && <Dot who={one.who} />}
            {one.name}
          </a>
        ))}
      </div>
    </details>
  );
}

const called = (who: Who | null, all: readonly { who: Who | null; name: string }[]) =>
  all.find((one) => one.who === who)?.name ?? `Agent ${who}`;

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
                key: `${entry.at} ${entry.did} ${'task' in entry ? entry.task : whoIs(entry.who)}`,
                href: place ? to(desk.project.name, place) : undefined,
                cells: [
                  <span key="when" className="about">
                    {clock(entry.at)}
                  </span>,
                  <By key="who" who={entry.who} />,
                  text,
                  place?.on === 'task' && (
                    <span key="task" className="about">
                      {`Task ${place.id}`}
                    </span>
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
  const all: { who: Who | null; name: string }[] = [
    { who: null, name: 'Everyone' },
    ...FIVE.map((one) => ({ who: one, name: nameOf(one) })),
    ...owns(state.facts).map(({ id, name }) => ({ who: id, name })),
  ];
  const lines = who === null ? (log ?? []) : linesOf(log, who, agents);

  return (
    <>
      <Head title="Activity" sub="Everything the team did in this project.">
        <Filter name={desk.project.name} who={who} all={all} />
      </Head>
      <Said line={faults(state, ['log'])} />
      {lines.length > 0 ? (
        // Another agent begins with its first lines.
        <Days key={who ?? 'all'} desk={desk} state={state} log={lines} />
      ) : (
        log && (
          <Panel label="Activity">
            <p className="body note">{narrowed(who === null ? null : called(who, all))}</p>
          </Panel>
        )
      )}
    </>
  );
}
