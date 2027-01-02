import { useState, type FormEvent } from 'react';
import type { Release } from '../../shared/release';
import { exampleWorkflow, parseWorkflow, workflowLimit } from '../../shared/workflow';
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
  choose: (script: string, workflow?: string) => void;
}) {
  // The name as the user types it. It starts as the one that was saved.
  const [script, setScript] = useState(release.script ?? '');
  const [workflow, setWorkflow] = useState(release.workflow ?? '');
  const invalid = !!workflow.trim() && !parseWorkflow(workflow);
  const changed = workflow.trim() !== (release.workflow ?? '');
  const able = !doing && !invalid && (changed || script.trim() !== (release.script ?? ''));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (able) choose(script, changed ? workflow : undefined);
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
        <label htmlFor="workflow">Browser workflow before release</label>
        <p className="hint">
          Optional. Runs on one page of your static build without internet access. A failure or
          missing build holds automatic releases for review. Clear to remove.
        </p>
        <More title="How to write a workflow">
          <p className="hint">
            Start with open and a local path. Use # for an ID or @ for a data-testid. Each target
            must be unique. Fill accepts sample, name or email for synthetic values. End with expect
            and a visible target. Optional text must match exactly. Use up to ten lines. Leave out
            private data.
          </p>
          <pre>{exampleWorkflow}</pre>
        </More>
        <textarea
          id="workflow"
          value={workflow}
          placeholder={exampleWorkflow}
          rows={4}
          maxLength={workflowLimit}
          disabled={doing}
          aria-invalid={invalid}
          spellCheck={false}
          onChange={(event) => setWorkflow(event.target.value)}
        />
        {invalid && (
          <p role="alert" className="note problem">
            Use a local path, then click, fill or expect. End with an expectation.
          </p>
        )}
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
  viaPull,
}: {
  viaPull?: boolean;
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
  choose: (script: string, workflow?: string) => void;
  /** The address of Settings, where the part "Page speed" is. */
  settings: string;
}) {
  // A new saved address resets only this field so the checks in Proof stay as typed.
  const [url, setUrl] = useState(release.url ?? '');
  const [saved, setSaved] = useState(release.url);
  if (release.url !== saved) {
    setSaved(release.url);
    setUrl(release.url ?? '');
  }
  // Without an address there is no page to test a release on.
  const able = !doing && (release.on || url.trim() !== '');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (able && !release.on) turn(true, url);
  };

  return (
    <Switch
      title="Auto-deploy to main"
      words={
        viaPull
          ? 'Require pull requests is on. This grants permission for eligible merges in Autonomous mode. Direct pushes to main stay off.'
          : further(release)
      }
      label="Forge and Beacon release by themselves for this project"
      on={release.on}
      locked={!able}
      turn={(on) => turn(on, url)}
    >
      {release.confirm && (
        <p className="note problem" role="status">
          Confirm release permission. Your previous setting could have come from a website check.
          Automatic releases are off until you enable them.
        </p>
      )}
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
