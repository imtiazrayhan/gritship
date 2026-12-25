import { useState, type FormEvent } from 'react';
import type { Release } from '../../shared/release';
import { mandate } from './forging';

/**
 * The release switch of a project: whether Forge releases by itself, and the live page that a
 * release is tested on.
 */
export function Launch({
  release,
  doing,
  said,
  turn,
}: {
  release: Release;
  /** True while a turn of the switch is on its way: the app looks at the page first. */
  doing: boolean;
  /** Why the last turn did not work, when it did not. */
  said: string | null;
  turn: (on: boolean, url: string) => void;
}) {
  // The address as the user types it. It starts as the one that was saved.
  const [url, setUrl] = useState(release.url ?? '');
  // Without an address there is no page to test a release on.
  const able = !doing && (release.on || url.trim() !== '');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (able && !release.on) turn(true, url);
  };

  return (
    <section className="plan launch" aria-label="Release">
      <header>
        <h2>Release</h2>
        <button
          type="button"
          role="switch"
          className="switch"
          aria-checked={release.on}
          aria-label="Forge releases by itself for this project"
          disabled={!able}
          onClick={() => turn(!release.on, url)}
        />
        <span className="about" aria-hidden="true">
          {release.on ? 'On' : 'Off'}
        </span>
      </header>
      <p className="about">{mandate(release)}</p>
      <form className="add" onSubmit={submit}>
        <label htmlFor="live">The live page of the product</label>
        <div className="field">
          <input
            id="live"
            type="text"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="www.your-product.com"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            // While the switch is on, this is the page that releases are tested on.
            disabled={doing || release.on}
          />
        </div>
      </form>
      <div className="told" aria-live="polite">
        {doing && <p className="note">GritShip looks at the page…</p>}
        {said && <p className="note problem">{said}</p>}
      </div>
    </section>
  );
}
