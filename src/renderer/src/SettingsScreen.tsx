import { useEffect, useRef, useState, type FormEvent } from 'react';
import { automatic } from '../../shared/autonomy';
import type { Helm } from '../../shared/helm';
import type { ProfileEdit, AgentId, Profile } from '../../shared/profile';
import type { Project } from '../../shared/project';
import type { Release } from '../../shared/release';
import type { Desk, Screen } from './desk';
import {
  briefKeys,
  briefLabels,
  briefLimit,
  projectTypes,
  isProjectType,
  type ProductBrief,
} from '../../shared/product';
import { AutomationSettings } from './Automation';
import { Facts } from './Facts';
import { OutcomesPanel } from './OutcomesPanel';
import { PulsePanel } from './PulsePanel';
import { Mail } from './Mail';
import { Badge, Head, More, Panel, PLAIN, Said, Tabs } from './Parts';
import { AGAIN, blocked, BUILT, byline, follows, promise, READING } from './reading';
import { hashOf, to, type Measurement, type SettingsTab } from './route';
import { Services } from './Services';
import { ToolList } from './ToolsScreen';
import './settings.css';

/** What an AI understood of the project. The user can correct the words, or have it read again. */
function Understood({
  project,
  found,
  busy,
  stop,
  save,
  read,
}: {
  project: Project;
  found: Profile;
  busy: 'read' | 'save' | undefined;
  /** Why the project cannot be read now, or null when it can. */
  stop: string | null;
  save: (words: ProfileEdit) => void;
  read: () => void;
}) {
  // The words as the user types them. They start again with each answer of the app, and not when
  // it refused them: then the user goes on from what was typed.
  const [from, setFrom] = useState(found);
  const [about, setAbout] = useState(found.about);
  const [audience, setAudience] = useState(found.audience);
  const [brief, setBrief] = useState<ProductBrief>(found.brief ?? {});
  const [choice, setChoice] = useState<NonNullable<ProfileEdit['typeOverride']>>(
    found.typeOverride ?? 'auto',
  );
  const [research, setResearch] = useState(!!found.research);
  const [topic, setTopic] = useState(found.research ?? '');
  if (found !== from) {
    setBrief(found.brief ?? {});
    setChoice(found.typeOverride ?? 'auto');
    setResearch(!!found.research);
    setTopic(found.research ?? '');
    setFrom(found);
    setAbout(found.about);
    setAudience(found.audience);
  }
  const briefChanged = briefKeys.some((k) => (brief[k] ?? '').trim() !== (found.brief?.[k] ?? ''));
  const typeChanged = choice !== (found.typeOverride ?? 'auto');
  const publishing =
    project.repo && (choice === 'auto' ? found.classification?.type : choice) === 'publishing';
  const topicChanged =
    publishing && (research !== !!found.research || (research && topic.trim() !== found.research));
  const needsSave = typeChanged || topicChanged || briefChanged;
  const changed = needsSave || about.trim() !== found.about || audience.trim() !== found.audience;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save({
      about,
      audience,
      ...(briefChanged && { brief }),
      ...(typeChanged && { typeOverride: choice }),
      ...(topicChanged && { research: research ? topic.trim() : '' }),
    });
  };

  return (
    <form className="words" onSubmit={submit}>
      <p className="hint">{byline(found)} Edit the description and audience below.</p>
      <label htmlFor="project-type">Project type</label>
      <select
        id="project-type"
        value={choice}
        disabled={busy !== undefined}
        onChange={(event) => {
          const value = event.target.value;
          setChoice(isProjectType(value) ? value : 'auto');
        }}
      >
        <option value="auto">
          {found.classification
            ? 'Automatic · ' + projectTypes[found.classification.type]
            : 'Automatic · read again to detect'}
        </option>
        {Object.entries(projectTypes).map(([type, name]) => (
          <option key={type} value={type}>
            {name}
          </option>
        ))}
      </select>
      {found.classification && (
        <p className="hint">Scan suggestion · {found.classification.reason}</p>
      )}
      {publishing && (
        <>
          <p className="hint">
            Beacon shows the article archive, internal links and a four-week editorial plan. Your
            choice survives a new reading.
          </p>
          <label className="row research-setting">
            <input
              type="checkbox"
              checked={research}
              disabled={busy !== undefined}
              onChange={(event) => setResearch(event.target.checked)}
            />{' '}
            Research article sources
          </label>
          <p className="hint">
            On Beacon runs, Claude Code can search and read public sources for a topic you choose,
            even with automatic SEO. This replaces the usual topic search. GritShip checks cited
            passages online. You review each proposal before writing starts.
          </p>
          {research && (
            <>
              <label htmlFor="public-topic">Public research topic</label>
              <input
                id="public-topic"
                required
                pattern=".*\S.*"
                maxLength={180}
                value={topic}
                placeholder="For example, measuring newsletter engagement"
                disabled={busy !== undefined}
                onChange={(event) => setTopic(event.target.value)}
              />
              <p className="hint">
                Use a subject you’re comfortable sharing publicly. Leave out private details.
              </p>
            </>
          )}
        </>
      )}
      <label htmlFor="about">What the product is</label>
      <textarea
        id="about"
        rows={3}
        maxLength={400}
        value={about}
        onChange={(event) => setAbout(event.target.value)}
        disabled={busy !== undefined}
      />
      <label htmlFor="audience">Who it is for</label>
      <textarea
        id="audience"
        rows={2}
        maxLength={300}
        value={audience}
        onChange={(event) => setAudience(event.target.value)}
        disabled={busy !== undefined}
      />
      {project.repo && (
        <More title="Product brief">
          <p className="hint">
            Saved facts survive a new reading. Helm, Radar, Forge and Beacon can use them with your
            AI provider for repository work. Leave out secrets and personal details.
          </p>
          {found.intelligence?.suggestions && (
            <p className="hint">Sources for suggestions · {found.intelligence.evidence}</p>
          )}
          {briefKeys.map((key) => {
            const suggestion = found.intelligence?.suggestions?.[key];
            const change = (value: string) => setBrief((old) => ({ ...old, [key]: value }));
            return (
              <div className="words" key={key}>
                <label htmlFor={'brief-' + key}>{briefLabels[key]}</label>
                <textarea
                  id={'brief-' + key}
                  rows={2}
                  maxLength={briefLimit}
                  value={brief[key] ?? ''}
                  onChange={(event) => change(event.target.value)}
                  disabled={busy !== undefined}
                />
                {suggestion && suggestion !== brief[key] && (
                  <div className="row">
                    <span className="hint">{suggestion}</span>
                    <button
                      type="button"
                      className="button"
                      disabled={busy !== undefined}
                      onClick={() => change(suggestion)}
                    >
                      Use suggestion
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </More>
      )}
      {found.stack.length > 0 && <p className="hint">Built with: {found.stack.join(', ')}.</p>}
      <div className="row">
        <button
          type="submit"
          className="button primary"
          disabled={!changed || !about.trim() || busy !== undefined}
        >
          {busy === 'save' ? 'Saving…' : 'Save changes'}
        </button>
        <button
          type="button"
          className="button"
          disabled={busy !== undefined || stop !== null || needsSave}
          onClick={read}
        >
          {busy === 'read' ? 'Reading…' : 'Read again'}
        </button>
      </div>
      <Said
        line={
          needsSave && !busy
            ? { text: 'Choose “Save changes” before reading again.', problem: false }
            : null
        }
      />
      <p className="hint">{AGAIN}</p>
      <More title="What a reading does">
        <p className="about">{promise(project, true)}</p>
      </More>
    </form>
  );
}

const SUGGESTED_SWITCH: Record<AgentId, 'radar' | 'give' | 'beacon' | 'signal'> = {
  board: 'radar',
  coder: 'give',
  growth: 'beacon',
  outreach: 'signal',
};

/** The agents of the app, and which of them the reading found to fit the project. */
function Suggested({
  agents,
  helm,
  repo,
  locked,
  turn,
}: {
  agents: Profile['agents'];
  helm: Helm | null;
  repo: boolean;
  locked: boolean;
  turn?: Desk['acts']['turn'];
}) {
  const isOn = (id: AgentId): boolean => {
    if (!helm) return false;
    switch (id) {
      case 'board':
        return helm.radar.on;
      case 'coder':
        return helm.forge.on;
      case 'growth':
        return helm.beacon.on;
      case 'outreach':
        return helm.signal.on;
    }
  };
  return (
    <Panel title="Suggested agents">
      <dl className="pairs">
        {agents.map(({ id, name, does, fits, why }) => {
          const canToggle = helm !== null && typeof turn === 'function' && (id !== 'coder' || repo);
          const on = isOn(id);
          return (
            <div key={id}>
              <dt>
                <span>{name}</span>
                {!fits && <Badge tone="grey">Not suggested</Badge>}
              </dt>
              <dd>
                <div className="suggested-head">
                  <div>
                    <p>{does}</p>
                    <p className="hint">{why}</p>
                  </div>
                  {canToggle && (
                    <button
                      type="button"
                      role="switch"
                      className="switch"
                      aria-checked={on}
                      aria-label={`Autopilot for ${name}`}
                      disabled={locked || !helm.on}
                      onClick={() => turn(SUGGESTED_SWITCH[id], !on)}
                    />
                  )}
                </div>
              </dd>
            </div>
          );
        })}
      </dl>
      <div className="body more">
        <More title="What starts each of them">
          <p className="about">{BUILT}</p>
        </More>
      </div>
    </Panel>
  );
}

function LiveUrl({
  release,
  save,
}: {
  release: Release;
  save: (url: string) => Promise<{ ok: true } | { ok: false; text: string }>;
}) {
  const [url, setUrl] = useState(release.url ?? '');
  const [busy, setBusy] = useState(false);
  const [fault, setFault] = useState<string | null>(null);
  const dirty = url.trim() !== (release.url ?? '');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setFault(null);
    const res = await save(url);
    if (!res.ok) setFault(res.text);
    setBusy(false);
  };

  return (
    <form className="body words" onSubmit={(e) => void submit(e)}>
      <label htmlFor="project-live-url">Live website URL</label>
      <p className="hint">
        Signal can link to this page or a more relevant public page on the same site in new outreach
        drafts. GritShip uses the URL you enter for page speed checks and auto-deploy verification.
      </p>
      <div className="beside">
        <input
          id="project-live-url"
          type="text"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="https://your-product.com"
          {...PLAIN}
          disabled={busy}
        />
        <button type="submit" className="button" disabled={busy || !dirty}>
          {busy ? 'Saving…' : 'Save URL'}
        </button>
      </div>
      {fault && <p className="note problem">{fault}</p>}
    </form>
  );
}

function RemoveProject({
  name,
  remove,
}: {
  name: string;
  remove: () => Promise<{ ok: true } | { ok: false; why: string }>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fault, setFault] = useState<string | null>(null);

  const confirm = async () => {
    setBusy(true);
    setFault(null);
    const res = await remove();
    if (res.ok) {
      window.location.hash = hashOf({ at: 'projects' });
      return;
    }
    setFault(res.why);
    setBusy(false);
  };

  return (
    <div className="body remove">
      {confirming ? (
        <div className="words">
          <p className="note">
            Remove <strong>{name}</strong> from GritShip? This deletes GritShip&apos;s local clone,
            tasks, and logs. Your GitHub repo and your own working folder on this Mac are untouched.
          </p>
          <div className="row">
            <button type="button" className="button" disabled={busy} onClick={() => void confirm()}>
              {busy ? 'Removing…' : 'Yes, remove project'}
            </button>
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="button" onClick={() => setConfirming(true)}>
          Remove project
        </button>
      )}
      {fault && <p className="note problem">{fault}</p>}
    </div>
  );
}

/** What GritShip understood, the mail connections, the services and the project itself. */
function Permissions({ helm, release }: { helm: Helm; release: Release }) {
  const monitor = helm.sentinel;
  const legacy = !!helm.autonomy && !helm.autonomy.delivery && automatic(helm.autonomy, 'releases');
  const merge =
    release.on &&
    !release.script &&
    monitor?.github &&
    monitor.mode === 'autonomous' &&
    (monitor.requirePull || legacy);
  const direct = release.on && !monitor?.requirePull;
  return (
    <div className="body">
      <strong>Current permissions for eligible changes</strong>
      <ul className="bullets">
        <li>Push task branches · Allowed</li>
        <li>Open pull requests · Allowed</li>
        <li>Merge pull requests · {merge ? 'Allowed' : 'Off'}</li>
        <li>Push directly to main · {direct ? 'Allowed' : 'Off'}</li>
      </ul>
      {!helm.on && (
        <p className="hint">
          Autopilot is paused. These permissions still apply to work you start.
        </p>
      )}
      {release.confirm && (
        <p className="hint">
          The earlier setting only recorded a verified URL. Confirm release permission before
          automatic releases can resume.
        </p>
      )}
    </div>
  );
}

export function SettingsScreen({
  desk,
  state,
  ai,
  tab,
  connect,
}: Screen & { tab?: SettingsTab; connect?: Measurement }) {
  const target = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!connect) return;
    // App resets the new screen to its top after the child effects.
    const frame = requestAnimationFrame(() => {
      const summary = target.current?.querySelector<HTMLElement>('details[open] > summary');
      (summary ?? target.current)?.scrollIntoView({ block: 'start' });
      summary?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [connect]);
  const { project, acts } = desk;
  const { facts, doing, said } = state;
  const { profile, helm, release, services, mail } = facts;
  const found = profile?.found;
  const busy = doing.read;
  const stop = blocked(project, ai);
  const hasAgents = !!found?.agents.length;
  const current = connect ? 'metrics' : tab === 'agents' && !hasAgents ? undefined : tab;

  return (
    <>
      <Head title="Settings" sub={project.name} />
      <Tabs
        items={[
          { text: 'Project', href: to(project.name, { on: 'settings' }), on: !current },
          ...(hasAgents
            ? [
                {
                  text: 'Agents',
                  href: to(project.name, { on: 'settings', tab: 'agents' }),
                  on: current === 'agents',
                },
              ]
            : []),
          {
            text: 'Metrics',
            href: to(project.name, { on: 'settings', tab: 'metrics' }),
            on: current === 'metrics',
          },
          {
            text: 'Mail & services',
            href: to(project.name, { on: 'settings', tab: 'connections' }),
            on: current === 'connections',
          },
        ]}
      />
      {/* Switching tabs must leave unsaved edits in their fields. */}
      <div className="settings-layout">
        <div className="settings-project" hidden={!!current}>
          {helm?.one && (
            <Panel title="Project automation">
              <div className="body">
                <p>
                  Find one bug keeps changes local until you choose Open PR. Automatic merges and
                  direct pushes are off.
                </p>
                <a href={to(project.name, { on: 'overview' })}>See the investigation in Today</a>
              </div>
            </Panel>
          )}
          {helm && !helm.one && (
            <AutomationSettings
              key={JSON.stringify(helm.autonomy)}
              desk={desk}
              current={helm.autonomy}
              permissions={
                project.repo && release ? <Permissions helm={helm} release={release} /> : undefined
              }
              mail={mail ?? []}
              locked={doing.helm !== undefined}
            />
          )}
          {said.helm?.problem && <Said line={said.helm} />}
          <Panel title="What GritShip understood">
            <div className="body">
              {found && (
                <Understood
                  project={project}
                  found={found}
                  busy={busy}
                  stop={stop}
                  save={acts.correct}
                  read={acts.read}
                />
              )}
              {profile && !found && (
                <>
                  <p className="about">{promise(project, false)}</p>
                  {profile.starts && <p className="about">{follows(project)}</p>}
                  <div className="row">
                    <button
                      type="button"
                      className="button primary"
                      disabled={busy !== undefined || stop !== null}
                      onClick={acts.read}
                    >
                      {busy ? 'Reading…' : 'Read the project'}
                    </button>
                  </div>
                </>
              )}
              <Said
                line={[
                  ...(busy === 'read' ? [{ text: READING, problem: false }] : []),
                  ...(said.read ? [{ text: said.read, problem: true }] : []),
                  ...(profile && stop ? [{ text: stop, problem: false }] : []),
                ]}
              />
            </div>
          </Panel>
        </div>
        <div className="settings-agents" hidden={current !== 'agents'}>
          {found && hasAgents && (
            <Suggested
              agents={found.agents}
              helm={helm}
              repo={project.repo !== null}
              locked={doing.helm !== undefined}
              turn={acts.turn}
            />
          )}
          {/* A turn of a switch says nothing when it worked. */}
          <Said line={said.helm?.problem ? said.helm : null} />
        </div>
        <div className="settings-metrics" hidden={current !== 'metrics'}>
          <div ref={connect && connect !== 'search' ? target : undefined}>
            <OutcomesPanel
              key={project.name}
              name={project.name}
              settings
              preferred={connect === 'search' ? undefined : connect}
            />
          </div>
          <div ref={connect === 'search' ? target : undefined}>
            <PulsePanel
              key={project.name}
              name={project.name}
              settings
              expand={connect === 'search'}
            />
          </div>
        </div>
        <div className="settings-connections" hidden={current !== 'connections'}>
          <Mail
            project={project.name}
            connections={mail}
            busy={doing.mail ?? null}
            said={said.mail ?? null}
            connect={acts.connect}
            remove={acts.disconnect}
            signature={acts.signature}
          />
          {/* Without the connections the switch of Gmail would say that there is none. */}
          {services && mail && (
            <details
              className="shut optional-services"
              open={!!mail.length || services.github || services.gmail || services.speed}
            >
              <summary>
                <h2>Services</h2>
                <span className="hint">
                  {project.repo ? 'GitHub, Gmail and page speed' : 'Gmail and page speed'}
                </span>
              </summary>
              <Services
                services={services}
                repo={project.repo !== null}
                page={project.repo ? (release?.url ?? null) : project.site}
                released={project.repo !== null && release?.on === true}
                connected={mail.some(({ service }) => service === 'gmail')}
                doing={doing.services === true}
                said={said.services ?? null}
                turn={acts.serve}
                time={acts.speed}
              />
            </details>
          )}
        </div>
        <div className="settings-project" hidden={!!current}>
          <Panel title="Project">
            <Facts project={project} />
            {project.repo && release && typeof acts?.setLiveUrl === 'function' && (
              <LiveUrl key={release.url ?? ''} release={release} save={acts.setLiveUrl} />
            )}
            {typeof acts?.removeProject === 'function' && (
              <RemoveProject name={project.name} remove={acts.removeProject} />
            )}
          </Panel>
          <Panel title="AI tools">
            <ToolList ai={ai} />
            <a className="foot" href={hashOf({ at: 'tools' })}>
              Open the AI tools
            </a>
            <a className="foot" href={hashOf({ at: 'preferences' })}>
              App preferences &amp; notifications
            </a>
          </Panel>
        </div>
      </div>
    </>
  );
}
