import type { Source } from '../../shared/agents';
import type { Services as Known } from '../../shared/services';
import { ABOUT, measures, NAMES, SPEED, unconnected, unnamed } from './serving';

/** One service with its switch. `stop` says what is missing for it, and then it can only go off. */
function Service({
  name,
  label,
  about,
  on,
  stop = null,
  doing,
  said,
  turn,
}: {
  name: string;
  /** What the switch does, for a reader who does not see the screen. */
  label: string;
  about: readonly string[];
  on: boolean;
  stop?: string | null;
  doing: boolean;
  /** Why the last turn did not work, when it did not. */
  said: string | null;
  turn: (on: boolean) => void;
}) {
  return (
    <section className="plan service" aria-label={name}>
      <header>
        <h2>{name}</h2>
        <button
          type="button"
          role="switch"
          className="switch"
          aria-checked={on}
          aria-label={label}
          disabled={doing || (stop !== null && !on)}
          onClick={() => turn(!on)}
        />
        <span className="about" aria-hidden="true">
          {on ? 'On' : 'Off'}
        </span>
      </header>
      {stop && <p className={on ? 'note problem' : 'note'}>{stop}</p>}
      {about.map((text) => (
        <p className="about" key={text}>
          {text}
        </p>
      ))}
      <div className="told" aria-live="polite">
        {said && <p className="note problem">{said}</p>}
      </div>
    </section>
  );
}

/**
 * The services of a project and the speed of its live page, each with its switch. GitHub is there
 * only for a project with a repo.
 */
export function Services({
  services,
  repo,
  page,
  connected,
  doing,
  said,
  turn,
}: {
  services: Known;
  repo: boolean;
  /** The address of the live page. Null when the user named none. */
  page: string | null;
  /** True when the user connected Gmail. */
  connected: boolean;
  /** True while a turn of a switch is on its way. */
  doing: boolean;
  /** Why the last turn did not work, and of which switch, when it did not. */
  said: { at: keyof Known; text: string } | null;
  turn: (what: keyof Known, on: boolean) => void;
}) {
  const state = (what: keyof Known) => ({
    on: services[what],
    doing,
    said: said?.at === what ? said.text : null,
    turn: (on: boolean) => turn(what, on),
  });
  const of = (what: Source) => ({ name: NAMES[what], about: ABOUT[what], ...state(what) });
  return (
    <>
      {repo && (
        <Service label="GritShip reads this repo on GitHub for your agents" {...of('github')} />
      )}
      <Service
        label="GritShip reads the mails that name this product for agents of your own"
        stop={connected ? null : unconnected(services.gmail)}
        {...of('gmail')}
      />
      <Service
        name="Page speed"
        label="GritShip measures how fast the live page of this product loads, for Radar"
        about={page ? [measures(page, repo), ...SPEED] : SPEED}
        stop={page ? null : unnamed(services.speed)}
        {...state('speed')}
      />
    </>
  );
}
