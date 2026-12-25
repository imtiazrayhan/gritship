import { useState, type FormEvent, type ReactNode } from 'react';
import type { Source } from '../../shared/agents';
import type { Services as Known } from '../../shared/services';
import { ABOUT, LOST, measures, NAMES, sameAddress, SPEED, unconnected } from './serving';

/**
 * One service with its switch. `stop` says what is missing for it, and then it can only go off. The
 * same is so while it is not `able`, where a field that is empty says enough.
 */
function Service({
  name,
  label,
  about,
  on,
  stop = null,
  able = true,
  doing,
  said,
  turn,
  children,
}: {
  name: string;
  /** What the switch does, for a reader who does not see the screen. */
  label: string;
  about: readonly string[];
  on: boolean;
  stop?: string | null;
  able?: boolean;
  doing: boolean;
  /** Why the last turn did not work, when it did not. */
  said: string | null;
  turn: (on: boolean) => void;
  /** What the switch needs from the user. It stands next to the switch. */
  children?: ReactNode;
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
          disabled={doing || ((stop !== null || !able) && !on)}
          onClick={() => turn(!on)}
        />
        <span className="about" aria-hidden="true">
          {on ? 'On' : 'Off'}
        </span>
      </header>
      {stop && <p className={on ? 'note problem' : 'note'}>{stop}</p>}
      {children}
      <div className="told" aria-live="polite">
        {said && <p className="note problem">{said}</p>}
      </div>
      {about.map((text) => (
        <p className="about" key={text}>
          {text}
        </p>
      ))}
    </section>
  );
}

/**
 * The switch of page speed. For a project with a repo it has a field for the address of the live
 * page, which is the one of the release too. A website is measured at its site.
 */
function PageSpeed({
  repo,
  page,
  released,
  on,
  doing,
  said,
  turn,
}: {
  repo: boolean;
  page: string | null;
  released: boolean;
  on: boolean;
  doing: boolean;
  said: string | null;
  turn: (on: boolean, url: string) => void;
}) {
  // The address as the user types it. It starts as the one that was saved, and starts again when
  // the part "Release" saved another one. A `key` would do that too, but the switch would lose
  // the focus each time that it saves an address.
  const [url, setUrl] = useState(page ?? '');
  const [saved, setSaved] = useState(page);
  if (page !== saved) {
    setSaved(page);
    setUrl(page ?? '');
  }
  // While one of the two switches is on, the saved page is in use.
  const closed = on || released;
  const able = !repo || released || url.trim() !== '';

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (able && !closed && !doing) turn(true, url);
  };

  return (
    <Service
      name="Page speed"
      label="GritShip measures how fast the live page of this product loads, for Radar"
      about={!repo && page ? [measures(page), ...SPEED] : SPEED}
      on={on}
      stop={on && !page ? LOST : null}
      able={able}
      doing={doing}
      said={said}
      turn={(on) => turn(on, url)}
    >
      {repo && (
        <form className="add" onSubmit={submit}>
          <label htmlFor="page">The live page of the product</label>
          <div className="field">
            <input
              id="page"
              type="text"
              value={closed ? (page ?? '') : url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="www.your-product.com"
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              disabled={doing || closed}
            />
          </div>
          <p className="note">{sameAddress(on, released)}</p>
        </form>
      )}
    </Service>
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
  released,
  connected,
  doing,
  said,
  turn,
  time,
}: {
  services: Known;
  repo: boolean;
  /** The address of the live page. Null when the user named none. */
  page: string | null;
  /** True while the release is on. The address of the live page is changed there then. */
  released: boolean;
  /** True when the user connected Gmail. */
  connected: boolean;
  /** True while a turn of a switch is on its way. */
  doing: boolean;
  /** Why the last turn did not work, and of which switch, when it did not. */
  said: { at: keyof Known; text: string } | null;
  turn: (what: Source, on: boolean) => void;
  /** Turns page speed. `url` is the address in its field. */
  time: (on: boolean, url: string) => void;
}) {
  const state = (what: keyof Known) => ({
    on: services[what],
    doing,
    said: said?.at === what ? said.text : null,
  });
  const of = (what: Source) => ({
    name: NAMES[what],
    about: ABOUT[what],
    ...state(what),
    turn: (on: boolean) => turn(what, on),
  });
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
      <PageSpeed repo={repo} page={page} released={released} {...state('speed')} turn={time} />
    </>
  );
}
