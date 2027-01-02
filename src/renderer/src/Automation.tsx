import { useEffect, useState } from 'react';
import {
  AUTO_SEND_PER_DAY,
  automatic,
  labels,
  onlySender,
  permissions,
  toggle,
  type Autonomy,
  type Permission,
} from '../../shared/autonomy';
import type { Connection } from '../../shared/mail';
import type { Desk } from './desk';
import { Panel } from './Parts';

function websitePermission(key: Permission) {
  return key === 'social' || key === 'outreach';
}

export function websiteChoice(choice?: Autonomy): Autonomy | undefined {
  if (!choice) return;
  if (choice.mode === 'full') return { ...choice, delivery: 'review' };
  return {
    mode: 'custom',
    automatic: choice.automatic.filter(websitePermission),
    ...(choice.sender && { sender: choice.sender }),
  };
}

export function Automation({
  choice,
  change,
  locked,
  mail,
  repo = true,
  oneTime,
}: {
  choice?: Autonomy;
  change: (next: Autonomy | undefined, once?: boolean) => void;
  oneTime?: boolean;
  locked: boolean;
  mail?: Connection[];
  repo?: boolean;
}) {
  const [available, setAvailable] = useState<Connection[]>([]);
  const outreach = choice && automatic(choice, 'outreach');
  useEffect(() => {
    if (!outreach || mail) return;
    let active = true;
    void window.gritship.mail
      .known()
      .then((senders) => {
        if (active) setAvailable(senders);
      })
      .catch(() => setAvailable([]));
    return () => {
      active = false;
    };
  }, [outreach, mail]);
  const senders = mail ?? available;
  const from = senders.find(
    (s) =>
      s.service === choice?.sender?.service &&
      s.address === choice.sender.address &&
      s.added === choice.sender.added,
  );
  const id = repo ? 'automation' : 'website-automation';
  return (
    <div className="automation">
      <div className="words">
        <label htmlFor={id}>
          {repo ? 'How much should GritShip do?' : 'Social and outreach automation'}
        </label>
        <select
          id={id}
          value={oneTime ? 'once' : (choice?.mode ?? 'standard')}
          disabled={locked}
          onChange={(e) => {
            const mode = e.target.value;
            if (mode === 'full') change({ mode, delivery: 'review', sender: choice?.sender });
            else if (mode === 'custom') change({ mode, automatic: [] });
            else if (mode === 'once') change(undefined, true);
            else change(undefined);
          }}
        >
          {oneTime !== undefined && <option value="once">Check public pages once</option>}
          <option value="standard">Standard autopilot</option>
          <option value="full">Fully autonomous</option>
          <option value="custom">Choose by area</option>
        </select>
      </div>
      {choice?.mode === 'full' && (
        <p className="hint">
          {repo &&
            'Agents build features, fix bugs and security issues, improve performance and onboarding, write docs and SEO content, and work on retention and growth. Failed checks get automatic retries while other work continues. '}
          Social posts are saved in Drafts for you to copy.
        </p>
      )}
      {choice?.mode === 'custom' && (
        <>
          <p id="automatic-help" className="hint">
            Check what GritShip can do automatically. Leave an area unchecked to review the task or
            draft first.
          </p>
          <fieldset
            aria-describedby="automatic-help"
            className="automation-areas"
            disabled={locked}
          >
            <legend>Automate</legend>
            {permissions
              .filter((key) => repo || websitePermission(key))
              .map((key) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    name={key}
                    checked={automatic(choice, key)}
                    onChange={() => {
                      const next = toggle(choice, key);
                      if (key === 'releases')
                        next.delivery = automatic(next, key) ? 'merge' : 'review';
                      change(next);
                    }}
                  />
                  {labels[key]}
                </label>
              ))}
          </fieldset>
          {automatic(choice, 'social') && (
            <p className="hint">Social posts stay in Drafts for you to copy.</p>
          )}
        </>
      )}
      {repo && choice && (choice.mode === 'full' || automatic(choice, 'releases')) && (
        <div className="words">
          <label htmlFor="delivery">Who releases changes to main?</label>
          <select
            id="delivery"
            disabled={locked}
            value={choice.delivery ?? 'legacy'}
            onChange={(event) => {
              const delivery = event.target.value;
              if (delivery !== 'review' && delivery !== 'direct' && delivery !== 'merge') return;
              const next =
                choice.mode === 'custom' && delivery === 'review'
                  ? toggle(choice, 'releases')
                  : choice;
              change({ ...next, delivery });
            }}
          >
            {!choice.delivery && (
              <option value="legacy" disabled>
                Previous release settings
              </option>
            )}
            <option value="review">I review and merge pull requests</option>
            <option value="merge">Sentinel merges eligible pull requests</option>
            <option value="direct">Agents push directly to main</option>
          </select>
          <p className="hint">
            {choice.delivery === 'direct'
              ? 'Agents can release to main without a pull request. You decide any PR merges.'
              : choice.delivery === 'merge'
                ? 'No direct pushes. Enables autonomous Sentinel review and merging after checks. A live test script requires your decision.'
                : choice.delivery === 'review'
                  ? 'You review and merge pull requests.'
                  : 'Choose a release route before you save other changes. The sender of outreach can be saved alone.'}
          </p>
        </div>
      )}
      {outreach && (
        <div className="words">
          <label htmlFor="outreach-account">Send new outreach from</label>
          <select
            id="outreach-account"
            disabled={locked || !senders.length}
            value={from?.service ?? ''}
            onChange={(event) => {
              const match = senders.find((s) => s.service === event.target.value);
              change({
                ...choice,
                sender: match && {
                  service: match.service,
                  address: match.address,
                  added: match.added,
                },
              });
            }}
          >
            <option value="">Drafts only until you select an account</option>
            {senders.map((s) => (
              <option key={s.service} value={s.service}>
                {s.address} · {s.service === 'gmail' ? 'Gmail' : 'Resend'}
              </option>
            ))}
          </select>
          {from?.service === 'resend' && !mail && (
            <p className="hint">
              This project will keep an encrypted copy of the selected Resend connection. Disconnect
              it in the project’s Mail &amp; services settings.
            </p>
          )}
          <p className="hint">
            {from
              ? `Signal can send up to ${AUTO_SEND_PER_DAY} new emails a day from this account without asking you. Existing drafts and link swaps wait for your review.`
              : 'Connect Gmail or Resend in Mail & services, then select the sender here. Other work continues.'}
          </p>
        </div>
      )}
    </div>
  );
}

export function AutomationSettings({
  desk,
  current,
  permissions,
  mail,
  locked,
}: {
  desk: Desk;
  current?: Autonomy;
  permissions?: React.ReactNode;
  mail: Connection[];
  locked: boolean;
}) {
  const [choice, change] = useState(current);
  const repo = !!desk.project.repo;
  return (
    <Panel title="Project automation">
      {permissions}
      <div className="body">
        <Automation choice={choice} change={change} mail={mail} locked={locked} repo={repo} />
        {!choice && (
          <p className="hint">
            {repo &&
              'Eligible tasks can push branches and open PRs. Returning to Standard leaves merges to you. '}
            You send outreach yourself. Scheduled social posts stop.
          </p>
        )}
        {choice && repo && !automatic(choice, 'releases') && (
          <p className="hint">
            Agents can push eligible branches and open pull requests. You control releases.
          </p>
        )}
        <p className="hint">Helm and the individual agent switches still control when work runs.</p>
        <div className="row">
          <button
            type="button"
            className="button primary"
            disabled={
              locked ||
              !!(
                repo &&
                choice &&
                automatic(choice, 'releases') &&
                !choice.delivery &&
                !onlySender(current, choice)
              ) ||
              JSON.stringify(choice) === JSON.stringify(current)
            }
            onClick={() => desk.acts.autonomy(choice ?? 'standard')}
          >
            Save automation
          </button>
        </div>
      </div>
    </Panel>
  );
}
