import { useState, type FormEvent } from 'react';
import type { Release } from '../../shared/release';
import { mandate, proof } from './forging';
import { SAME_AS_SPEED } from './serving';

/** The field for the script of the owner that tests the live site after a release. */
function Proof({
  release,
  doing,
  said,
  choose,
}: {
  release: Release;
  doing: boolean;
  /** Why the last name was not taken, when it was not. */
  said: string | null;
  /** Saves the name of the script. An empty one takes the script away. */
  choose: (script: string) => void;
}) {
  // The name as the user types it. It starts as the one that was saved.
  const [script, setScript] = useState(release.script ?? '');
  const able = !doing && script.trim() !== (release.script ?? '');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (able) choose(script);
  };

  return (
    <>
      {proof(release).map((text) => (
        <p className="about" key={text}>
          {text}
        </p>
      ))}
      <form className="add" onSubmit={submit}>
        <label htmlFor="proof">Your script that tests the live site</label>
        <div className="field">
          <input
            id="proof"
            type="text"
            value={script}
            onChange={(event) => setScript(event.target.value)}
            placeholder="test:live"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            disabled={doing}
          />
          <button type="submit" className="button" disabled={!able}>
            Save
          </button>
          {release.script && (
            <button
              type="button"
              className="button"
              disabled={doing}
              onClick={() => {
                setScript('');
                choose('');
              }}
            >
              Use no script
            </button>
          )}
        </div>
      </form>
      <div className="told" aria-live="polite">
        {said && <p className="note problem">{said}</p>}
      </div>
    </>
  );
}

/**
 * The release switch of a project: whether Forge releases by itself, the live page that a
 * release is tested on, and the script of the owner that tests the live site after it.
 */
export function Launch({
  release,
  doing,
  said,
  turn,
  unnamed,
  choose,
}: {
  release: Release;
  /** True while a turn of the switch is on its way: the app looks at the page first. */
  doing: boolean;
  /** Why the last turn did not work, when it did not. */
  said: string | null;
  turn: (on: boolean, url: string) => void;
  /** Why the last name of a script was not taken, when it was not. */
  unnamed: string | null;
  choose: (script: string) => void;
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
        <p className="note">{SAME_AS_SPEED}</p>
      </form>
      <div className="told" aria-live="polite">
        {doing && <p className="note">GritShip looks at the page…</p>}
        {said && <p className="note problem">{said}</p>}
      </div>
      <Proof release={release} doing={doing} said={unnamed} choose={choose} />
    </section>
  );
}
