import type { Services as Known } from '../../shared/services';
import { ABOUT } from './serving';

/** The services of a project, each with its switch. The first one is GitHub. */
export function Services({
  services,
  doing,
  said,
  turn,
}: {
  services: Known;
  /** True while a turn of the switch is on its way. */
  doing: boolean;
  /** Why the last turn did not work, when it did not. */
  said: string | null;
  turn: (on: boolean) => void;
}) {
  return (
    <section className="plan service" aria-label="GitHub">
      <header>
        <h2>GitHub</h2>
        <button
          type="button"
          role="switch"
          className="switch"
          aria-checked={services.github}
          aria-label="GritShip reads this repo on GitHub for your agents"
          disabled={doing}
          onClick={() => turn(!services.github)}
        />
        <span className="about" aria-hidden="true">
          {services.github ? 'On' : 'Off'}
        </span>
      </header>
      {ABOUT.map((text) => (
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
