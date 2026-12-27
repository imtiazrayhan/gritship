import type { ReactNode } from 'react';
import type { Line } from './beaconing';
import { runsOf } from './counting';
import type { Screen } from './desk';
import { Folded } from './Folded';
import { Now } from './Now';
import {
  Columns,
  Elapsed,
  Head,
  Panel,
  Paragraphs,
  Rows,
  Said,
  Stats,
  Stop,
  type Stat,
} from './Parts';
import { to, type Who } from './route';
import { atWork, since } from './surveying';
import { found, line, result, when } from './telling';

/**
 * The screen of an agent that runs and adds something: Radar, Beacon, Signal, and each one of the
 * user's own. The screen of each agent gives it the words, the numbers and the switches.
 */
export function AgentScreen({
  desk,
  state,
  who,
  name,
  sub,
  numbers,
  beforeFirstRun,
  said,
  more = [],
  none,
  action,
  switches,
  below,
}: Pick<Screen, 'desk' | 'state'> & {
  who: Who;
  name: string;
  /** What the agent does, in one line. */
  sub?: string;
  /** Empty until the app said them. */
  numbers: readonly Stat[];
  /** When the first run is available, put its explanation in the empty history panel. */
  beforeFirstRun?: boolean;
  /** What goes on, why the agent cannot run, or what a run that the user asked for came to. */
  said?: Line | readonly Line[] | null;
  /** What else is known of the last run and the next one. It is folded away. */
  more?: readonly Line[];
  /** Said in place of the runs of an agent that never ran. Without it the list speaks of the log. */
  none?: string;
  /** The button that has it run. */
  action?: ReactNode;
  /** What the agent does by itself: each one a `Switch`, or a part that draws one. */
  switches?: ReactNode;
  /** Optional extra panel rendered beneath the runs list (for example, Beacon's content changes). */
  below?: ReactNode;
}) {
  const { log, agents } = state.facts;
  const unread = state.said.log;
  const runs = runsOf(log, who, agents);
  const lines = [said ?? [], unread ? { text: unread, problem: true } : []].flat();
  const intro = beforeFirstRun && !runs.length ? lines.filter((line) => !line.problem) : [];
  const wide = (
    <>
      <Panel title={intro.length ? 'Before the first run' : 'Latest runs'}>
        {intro.length ? (
          <div className="body">
            <Paragraphs texts={intro.map((line) => line.text)} />
          </div>
        ) : runs.length > 0 ? (
          <Rows
            head={['When', 'Result', 'What it found']}
            cols="96px 110px minmax(0, 1fr)"
            items={runs.map((run) => {
              const { place } = line(run, state.facts);
              return {
                key: run.at,
                href: place ? to(desk.project.name, place) : undefined,
                cells: [<span className="about">{when(run.at)}</span>, result(run), found(run)],
              };
            })}
          />
        ) : (
          (none || log) && (
            <p className="body note">{none ?? `The log has no run of ${name} yet.`}</p>
          )
        )}
      </Panel>
      <Folded lines={more} />
      {below}
    </>
  );

  const stop = typeof desk.acts?.stop === 'function' ? desk.acts.stop : null;
  const running = Boolean(stop && state.doing && atWork(who, state));

  return (
    <>
      <Head title={name} dot={who} sub={sub}>
        {running && stop && (
          <>
            <Elapsed since={since(who, state)} />
            <Stop stop={stop} />
          </>
        )}
        {action}
      </Head>
      {/* Of an agent of the owner, the tool says only that one of them works: which one, the page knows. */}
      {(typeof who !== 'number' || running) && (
        <Now state={state} only={typeof who === 'number' ? 'own' : who} />
      )}
      <Said line={intro.length ? lines.filter((line) => line.problem) : lines} />
      {numbers.length > 0 && <Stats items={numbers} />}
      {switches ? (
        <Columns
          ratio={[2, 1]}
          wide={wide}
          side={<Panel title={`What ${name} does by itself`}>{switches}</Panel>}
        />
      ) : (
        wide
      )}
    </>
  );
}
