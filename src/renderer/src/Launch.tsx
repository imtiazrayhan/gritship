import { useState, type FormEvent } from 'react';
import type { Release } from '../../shared/release';
import { mandate, proof } from './forging';
import { More, Paragraphs, PLAIN, Said, Switch } from './Parts';
import { SAME_AS_SPEED } from './serving';
import { further } from './steering';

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
      <form className="words" onSubmit={submit}>
        <label htmlFor="proof">Your script that tests the live site</label>
        <More title="What this script does">
          <Paragraphs texts={proof(release)} />
        </More>
        <input
          id="proof"
          type="text"
          value={script}
          onChange={(event) => setScript(event.target.value)}
          placeholder="test:live"
          {...PLAIN}
          disabled={doing}
        />
        <div className="row">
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
      <Said line={said ? { text: said, problem: true } : null} />
    </>
  );
}

/**
 * The release switch of a project: whether Forge and Beacon release by themselves, the live page that a
 * release is tested on, and the script of the owner that tests the live site after it.
 */
export function Launch({
  release,
  doing,
  said,
  turn,
  saving,
  unnamed,
  choose,
  settings,
}: {
  release: Release;
  /** True while a turn of the switch is on its way: the app looks at the page first. */
  doing: boolean;
  /** Why the last turn did not work, when it did not. */
  said: string | null;
  turn: (on: boolean, url: string) => void;
  /** True while the name of a script is saved. No page is looked at then. */
  saving: boolean;
  /** Why the last name of a script was not taken, when it was not. */
  unnamed: string | null;
  choose: (script: string) => void;
  /** The address of Settings, where the part "Page speed" is. */
  settings: string;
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
    <Switch
      title="Auto-deploy to main"
      words={further(release)}
      label="Forge and Beacon release by themselves for this project"
      on={release.on}
      locked={!able}
      turn={(on) => turn(on, url)}
    >
      <More>
        <p className="about">{mandate(release)}</p>
        <p className="about">
          For deployment confirmation, serve the full Git commit ID in the X-GritShip-Commit header
          on this HTTPS page. Automatic experiments wait for a match.
        </p>
      </More>
      <form className="words" onSubmit={submit}>
        <label htmlFor="live">The live page of the product</label>
        <input
          id="live"
          type="text"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="www.your-product.com"
          {...PLAIN}
          // While the switch is on, this is the page that releases are tested on.
          disabled={doing || release.on}
        />
        <p className="note">{SAME_AS_SPEED}</p>
        <a href={settings}>Open Settings</a>
      </form>
      <Said
        line={[
          ...(doing ? [{ text: 'GritShip looks at the page…', problem: false }] : []),
          ...(said ? [{ text: said, problem: true }] : []),
        ]}
      />
      <Proof release={release} doing={doing || saving} said={unnamed} choose={choose} />
    </Switch>
  );
}
