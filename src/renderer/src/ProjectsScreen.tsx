import { useEffect, useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import type { Entry } from '../../shared/activity';
import { automatic, type Autonomy } from '../../shared/autonomy';
import { ONE_LIMIT } from '../../shared/one';
import { Automation, websiteChoice } from './Automation';
import type { AiState } from '../../shared/ai';
import type { Bridge } from '../../shared/bridge';
import type { Added, Project } from '../../shared/project';
import { target } from '../../shared/target';
import { LEAD, next, problem, STARTS, unseen, where, type Problem } from './adding';
import { Command } from './Command';
import { totalWaiting } from './counting';
import { looking, words, working, type Facts } from './desk';
import { unturned } from './forging';
import {
  Badge,
  By,
  Head,
  More,
  Panel,
  PLAIN,
  Rows,
  Said,
  Stats,
  Steps,
  PROJECT_STEPS,
  Two,
} from './Parts';
import { FIVE, hashOf, to } from './route';
import { useTyped, websiteSetup, repositorySetup, type RepositorySetup } from './typed';
import './settings.css';

/** What App.tsx knows of the projects on this Mac. */
export interface Projects {
  ai: AiState;
  /** Null until the app said which there are. */
  projects: readonly Project[] | null;
  /** Why the list is not there, or that the address named a project that is not on this Mac. */
  said: string | null;
  /** Has the list read again, after a project was added. */
  load: () => Promise<void>;
}

/** What the list knows of one project. */
export interface Seen {
  /** What the app said at the last look that worked. Null before the first one. */
  facts: Facts | null;
  /** Why the last look did not work, when it did not. */
  fault: string | null;
}

/**
 * Makes a project from a link and opens it. The list is read before that, because App.tsx finds
 * the new project there. The answer is why there is no project, or null.
 */
export async function enter(
  link: string,
  add: (link: string) => Promise<Added>,
  load: () => Promise<void>,
  open: (name: string) => void,
): Promise<Problem | null> {
  try {
    const added = await add(link);
    if (!added.ok) return problem(added.why, added.detail);
    await load();
    open(added.project.name);
    return null;
  } catch (error) {
    return problem('failed', words(error));
  }
}

type App = Pick<Bridge, 'board' | 'helm' | 'forge' | 'beacon' | 'signal' | 'agents' | 'sentinel'>;

/** Asks the app what the list shows of a project. No AI is asked. */
async function look(app: App, name: string): Promise<Facts> {
  const [board, helm, forge, beacon, signal, agents, pulls] = await Promise.all([
    app.board.known(name),
    app.helm.known(name),
    app.forge.known(name),
    app.beacon.known(name),
    app.signal.known(name),
    app.agents.known(name),
    app.sentinel?.known(name).catch(() => null),
  ]);
  return {
    ...{ board, helm, forge, beacon, signal, agents, pulls },
    ...{ profile: null, log: null, chats: null, release: null, services: null, mail: null },
  };
}

/**
 * Looks at each project now and then every 10 seconds while the page is seen, until the returned
 * function is called. Each one is heard of by itself, so a slow project or a broken one does not
 * hide the others.
 */
export function watch(
  app: App,
  names: readonly string[],
  heard: (name: string, now: Partial<Seen>) => void,
): () => void {
  let stopped = false;
  const asked = new Set<string>();
  const tell = (name: string, now: Partial<Seen>) => {
    asked.delete(name);
    if (!stopped) heard(name, now);
  };
  const glance = () => {
    for (const name of names) {
      if (asked.has(name)) continue;
      asked.add(name);
      void look(app, name).then(
        (facts) => tell(name, { facts, fault: null }),
        (error: unknown) => tell(name, { fault: words(error) }),
      );
    }
  };
  glance();
  const stop = looking(glance);
  return () => {
    stopped = true;
    stop();
  };
}

/** The agents that work in a project now, in the order of the sidebar. */
function atWork(facts: Facts): Entry['who'][] {
  const works = working({ facts, doing: {}, said: {}, posted: {} });
  return [
    ...FIVE.filter((who) =>
      who === 'forge'
        ? works.forge !== null
        : who === 'beacon'
          ? works.beacon || works.beaconWork !== null
          : works[who],
    ),
    ...(facts.helm?.sentinel?.busy ? ['sentinel' as const] : []),
    ...works.own,
  ];
}

/** The projects on this Mac, each a link to its overview. */
export function Listed({
  projects,
  ai,
  seen,
}: {
  projects: readonly Project[];
  ai: AiState;
  seen: ReadonlyMap<string, Seen>;
}) {
  const totals = { waiting: 0, open: 0, working: 0 };
  const unknown: string[] = [];
  let complete = true;
  const items = projects.map((project) => {
    const { name } = project;
    const { facts, fault } = seen.get(name) ?? { facts: null, fault: null };
    const link = { key: name, href: to(name, { on: 'overview' }) };
    const title = <Two title={name} sub={where(project)} />;
    if (!facts?.board) {
      complete = false;
      if (fault) unknown.push(unseen(name, fault));
      return {
        ...link,
        cells: [
          title,
          null,
          null,
          <span className="hint">{fault ? 'Unavailable' : 'Loading…'}</span>,
        ],
      };
    }
    const waiting = totalWaiting(facts);
    const open = facts.board.tasks.filter(({ closed }) => !closed).length;
    const agents = atWork(facts);
    totals.waiting += waiting;
    totals.open += open;
    totals.working += agents.length;
    return {
      ...link,
      cells: [
        title,
        waiting > 0 ? <Badge tone="blue">{waiting}</Badge> : 0,
        open,
        agents.length ? (
          <span className="works">
            {agents.map((who) => (
              <By key={typeof who === 'object' ? who.id : who} who={who} />
            ))}
          </span>
        ) : (
          <span className="hint">Idle</span>
        ),
      ],
    };
  });

  return (
    <>
      <Stats
        items={[
          { name: 'Projects', value: projects.length },
          { name: 'Waiting for you', value: complete ? totals.waiting : '—' },
          { name: 'Open tasks', value: complete ? totals.open : '—' },
          { name: 'Agents working', value: complete ? totals.working : '—' },
        ]}
      />
      <Panel label="Your projects">
        <Rows
          cols="minmax(0, 1fr) 140px 110px 160px"
          narrow={{ cols: 'minmax(0, 1fr) 108px 80px 140px', hide: [] }}
          head={['Project', 'Waiting for you', 'Open tasks', 'Agents working']}
          items={items}
          first={items.length}
        />
      </Panel>
      <Said
        line={[
          ...unknown.map((text) => ({ text, problem: true })),
          ...next([...projects], ai).map((text) => ({ text, problem: false })),
        ]}
      />
    </>
  );
}

const examples = [
  ['Sign up', 'A new user can create an account'],
  ['Sign in', 'A returning user can sign in'],
  ['Checkout', 'A buyer can complete checkout'],
] as const;

/** The form for a new project. */
function Add({
  first,
  claudeReady,
  connecting,
  saved,
  remember,
  load,
  cancel,
}: {
  first: boolean;
  claudeReady: boolean;
  connecting: boolean;
  saved: string;
  remember: (address: string) => void;
  load: () => Promise<void>;
  cancel?: () => void;
}) {
  const [pending, plan] = useTyped<RepositorySetup | null>(repositorySetup, null);
  const [link, setLink] = useState(saved || pending?.link || '');
  const [goal, setGoal] = useState(pending?.goal ?? '');
  const [ongoing, setOngoing] = useState(false);
  const parsed = target(link);
  const { kind } = parsed;
  const [checked, setChecked] = useState(false);
  const invalid = checked && link.trim() && parsed.kind === 'none' && problem(parsed.why, null);
  const address = useRef<HTMLInputElement>(null);
  const action = useRef<HTMLInputElement>(null);
  const once = kind === 'repo' && !ongoing;
  const website = kind === 'site';
  const [liveUrl, setLiveUrl] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const live = !website && /[?#]/.test(liveUrl) ? target(liveUrl) : null;
  const page = live?.kind === 'site' ? live.url : null;
  const needsConfirmation = page !== null && !confirmed;
  const updateLiveUrl = (value: string) => {
    setLiveUrl(value);
    setConfirmed(false);
  };
  const [selected, change] = useState<Autonomy>();
  const [standardWebsite, setStandardWebsite] = useState(false);
  const choice = website ? websiteChoice(selected) : ongoing ? selected : undefined;
  const publicCheck = website && !choice && !standardWebsite;
  const releases = !website && choice && automatic(choice, 'releases');
  const sends = choice?.sender;
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<Problem | null>(null);
  const fields = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The updated project list can push a warning below the window.
    if (trouble) fields.current?.scrollIntoView({ block: 'nearest' });
  }, [trouble]);
  // To clone a repo can take minutes, and the user can be on another screen by then.
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    // Consume the address once. Future visits to AI tools can be for another project.
    if (pending) plan(null);
    if (saved) {
      remember('');
      // App first moves to the page title. The form may be below a long list of projects.
      if (!first) requestAnimationFrame(() => address.current?.focus());
    }
    return () => {
      here.current = false;
    };
  }, []);

  const updateLink = (value: string) => {
    setLink(value);
    setChecked(false);
    setTrouble(null);
    const next = target(value);
    if (next.kind !== 'site' || !website) setStandardWebsite(false);
    if (next.kind !== 'site') return;
    // While typing github.com, the partial host can already look like a website.
    if ('github.com'.startsWith(next.host) && next.url.endsWith(next.host + '/')) return;
    updateLiveUrl('');
    setGoal('');
    setOngoing(false);
    change(websiteChoice);
  };

  const pickFolder = async () => {
    setTrouble(null);
    try {
      const picked = await window.gritship.projects.pickFolder();
      if (picked.ok) updateLink(picked.url);
      else if (picked.why) setTrouble({ text: picked.why, command: null });
    } catch (error) {
      setTrouble(problem('failed', words(error)));
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (kind === 'none') {
      setChecked(true);
      address.current?.focus();
      return;
    }
    if ((once && !goal.trim()) || needsConfirmation) return;
    if (connecting) {
      if (website) remember(link);
      else plan({ link, goal });
      window.location.hash = hashOf({ at: 'tools' });
      return;
    }
    setBusy(true);
    setTrouble(null);
    const trimmedLive = website ? '' : (page ?? liveUrl.trim());
    let warning: string | null = null;
    const why = await enter(
      link,
      async (given) => {
        const added = publicCheck
          ? await window.gritship.projects.add(given, undefined, 'website-once')
          : website && !choice
            ? await window.gritship.projects.add(given)
            : await window.gritship.projects.add(
                given,
                trimmedLive || undefined,
                once ? { mode: 'once', goal: goal.trim() } : (choice ?? 'maintenance'),
              );
        if (added.ok && added.liveIssue) {
          const { name } = added.project;
          warning =
            added.liveIssue === 'down'
              ? choice
                ? `The project "${name}" was added. Its live page did not answer. ${releases ? 'GritShip will check it again before deploying.' : 'You control releases.'}`
                : `The project "${name}" was added and its live URL was saved. The page did not pass verification. Auto-deploy is off. Update the URL in Settings when the page is available.`
              : `The project "${name}" was added, but its live website URL was not saved. ${unturned('link')} You can type it in the Settings of the project.`;
        }
        return added;
      },
      load,
      (name) => {
        // The overview would take the place of what is said here.
        if (here.current && !warning) window.location.hash = to(name, { on: 'overview' });
      },
    );
    if (!why) {
      setLink('');
      updateLiveUrl('');
      setGoal('');
      setOngoing(false);
      change(undefined);
    }
    setTrouble(why ?? (warning ? { text: warning, command: null } : null));
    setBusy(false);
  };

  return (
    <Panel title={first ? undefined : 'Add a project'} label="Add a project">
      <div className="body project-setup">
        <div id="project-starts" className={kind === 'none' ? 'intro' : undefined}>
          <div className="project-guide">
            {connecting ? (
              <>
                <h2>What happens next?</h2>
                <p>
                  {website
                    ? 'Connect Claude Code to check the public pages on this site.'
                    : once
                      ? 'Connect an AI tool on this Mac. Then review your goal before starting a one-time check.'
                      : 'Paste a GitHub project or choose a folder to check one action. A website link lets you check public pages.'}
                </p>
                <p className="hint">
                  Nothing starts until you confirm the scan. This step only keeps your answers in
                  this window.
                </p>
              </>
            ) : kind === 'none' ? (
              <>
                <h2>What happens next?</h2>
                <p>
                  With <strong>Find one bug</strong>, pick one action to check. Review any fix
                  before it goes to GitHub.
                </p>
                <p>For a website, Claude Code reads public pages and suggests improvements.</p>
              </>
            ) : once ? (
              <>
                <h2>What GritShip will check</h2>
                <p>
                  GritShip checks your Git and GitHub setup, then looks for a bug in the action you
                  describe. Your project needs a test command.
                </p>
                <p>
                  Any fix stays on this Mac until you choose to share it on GitHub. Automatic
                  releases and outreach are off.
                </p>
                <p className="hint">
                  Up to {ONE_LIMIT} AI tool starts on your plan, including retries. Your AI provider
                  receives the request and the files the tool reads.
                </p>
              </>
            ) : website ? (
              <>
                <h2>Website scan</h2>
                <p>
                  {publicCheck
                    ? 'Claude Code reads public pages once and adds suggestions to Work. No recurring work or outreach.'
                    : 'Agents can keep checking this site on your AI plan. ' +
                      (sends
                        ? 'Signal can send outreach from ' + sends.address + '.'
                        : 'Any outreach stays in drafts.')}{' '}
                  Website-only projects cannot change code or release it.
                </p>
              </>
            ) : (
              <h2>Ongoing maintenance</h2>
            )}
            {first && !website && !connecting && <p className="about">{LEAD}</p>}
          </div>
          {!connecting && !once && !website && (
            <div className="maintenance">
              <p>
                {kind === 'none' && <strong>Ongoing maintenance is optional. </strong>}
                {STARTS.plan}
              </p>
              <ul className="bullets">
                <li>{STARTS.checks}</li>
                <li>{STARTS.changes}</li>
                <li>
                  {!choice
                    ? STARTS.deploy
                    : releases
                      ? choice.delivery === 'merge'
                        ? 'Only Sentinel can merge eligible pull requests after checks and review. Direct pushes to main are off.'
                        : 'Eligible changes can reach main without a pull request. Without a live URL there is no live check or automatic rollback.'
                      : 'GritShip leaves pull requests for you to merge.'}
                </li>
                <li>
                  {sends
                    ? 'Signal can send new outreach automatically from ' + sends.address + '.'
                    : STARTS.mail}
                </li>
              </ul>
            </div>
          )}
        </div>
        <div className="project-fields" ref={fields}>
          <form className="add-project" onSubmit={(event) => void submit(event)}>
            <div className="words">
              <label htmlFor="link">
                {first ? 'GitHub project or website address' : 'Link to the repo or the website'}
              </label>
              <div className="beside">
                <input
                  ref={address}
                  id="link"
                  type="text"
                  value={link}
                  aria-invalid={invalid ? true : undefined}
                  aria-describedby={invalid ? 'link-error' : 'link-help'}
                  onChange={(event) => updateLink(event.target.value)}
                  onBlur={() => setChecked(true)}
                  placeholder="github.com/you/your-repo"
                  {...PLAIN}
                  autoFocus={first}
                  disabled={busy}
                />
                <button
                  type="button"
                  className="button"
                  disabled={busy}
                  onClick={() => void pickFolder()}
                >
                  Pick folder…
                </button>
              </div>
              {invalid ? (
                <p className="note problem" id="link-error" role="alert">
                  {invalid.text}
                </p>
              ) : (
                <p id="link-help" className="hint">
                  {website
                    ? 'A website scan only reads public pages.'
                    : 'Paste a link like github.com/you/your-repo or example.com. You can also pick a folder linked to GitHub.'}
                </p>
              )}
              {!connecting && website && !claudeReady && (
                <p className="note problem" role="status">
                  <a href={hashOf({ at: 'tools' })} onClick={() => remember(link)}>
                    Connect Claude Code
                  </a>{' '}
                  to scan this website. You can save the project now and scan it later.
                </p>
              )}
            </div>
            {!connecting && kind === 'repo' && (
              <div className="words">
                <label htmlFor="project-mode">What should GritShip do?</label>
                <select
                  id="project-mode"
                  value={ongoing ? 'ongoing' : 'once'}
                  disabled={busy}
                  onChange={(e) => {
                    setOngoing(e.target.value === 'ongoing');
                    if (e.target.value === 'once') change(undefined);
                  }}
                >
                  <option value="once">Find one bug</option>
                  <option value="ongoing">Ongoing maintenance</option>
                </select>
              </div>
            )}
            {once && (
              <div className="words">
                <label htmlFor="goal">What should someone be able to do?</label>
                <input
                  ref={action}
                  id="goal"
                  type="text"
                  required
                  maxLength={300}
                  placeholder="A buyer can complete checkout"
                  value={goal}
                  onChange={(e) => setGoal(e.target.value)}
                  disabled={busy}
                  aria-describedby="goal-help"
                />
                <div className="examples">
                  <span id="goal-help">Use an example</span>
                  {examples.map(([label, text]) => (
                    <button
                      key={label}
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setGoal(text);
                        action.current?.focus();
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {!connecting && !website && (!first || kind === 'repo') && (
              <div className="words">
                <label htmlFor="add-live-url">Live website URL (optional)</label>
                <input
                  id="add-live-url"
                  aria-describedby="deploy-hint"
                  type="text"
                  value={liveUrl}
                  onChange={(event) => updateLiveUrl(event.target.value)}
                  placeholder="https://your-product.com"
                  {...PLAIN}
                  disabled={busy}
                />
                <p id="deploy-hint" className="hint">
                  {once || !choice
                    ? 'Used for monitoring. Adding a URL never turns on automatic releases.'
                    : releases
                      ? 'Add a URL for live checks. Without one, agents can release to main without a live check or rollback.'
                      : 'GritShip uses this URL for page speed checks. You control releases.'}
                </p>
                {page && (
                  <>
                    <p id="verify-page" role="status">
                      GritShip verifies only the origin and path, without the query or fragment.
                      Confirm this address or edit the URL above.
                      <br />
                      <strong>{page}</strong>
                    </p>
                    <label className="confirm-live">
                      <input
                        type="checkbox"
                        aria-describedby="verify-page"
                        checked={confirmed}
                        onChange={() => setConfirmed(!confirmed)}
                        disabled={busy}
                      />
                      Use this address for verification
                    </label>
                  </>
                )}
              </div>
            )}
            {!connecting &&
              (website || (kind === 'repo' && ongoing)) &&
              (website ? (
                <details className="shut">
                  <summary>
                    Social and outreach automation ·{' '}
                    {publicCheck ? 'Optional' : choice ? 'Custom settings' : 'Standard autopilot'}
                  </summary>
                  <Automation
                    choice={choice}
                    change={(next, once) => {
                      change(next);
                      setStandardWebsite(!next && !once);
                    }}
                    locked={busy}
                    repo={false}
                    oneTime={publicCheck}
                  />
                </details>
              ) : (
                <Automation choice={choice} change={change} locked={busy} repo />
              ))}
            <div className="row">
              <button
                type="submit"
                className="button primary"
                aria-describedby="project-starts"
                disabled={busy || !link.trim() || (once && !goal.trim()) || needsConfirmation}
              >
                {connecting
                  ? website
                    ? 'Connect Claude Code'
                    : 'Continue to AI setup'
                  : busy
                    ? 'Adding…'
                    : once
                      ? 'Find one bug'
                      : website && !publicCheck
                        ? 'Enable website automation'
                        : website && claudeReady
                          ? 'Scan website'
                          : 'Add project'}
              </button>
              {cancel && (
                <button
                  type="button"
                  className="button"
                  disabled={busy}
                  onClick={() => {
                    setLink('');
                    updateLiveUrl('');
                    setGoal('');
                    setOngoing(false);
                    setStandardWebsite(false);
                    change(undefined);
                    setTrouble(null);
                    cancel();
                  }}
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
          <Said
            line={[
              ...(busy
                ? [
                    {
                      text: website
                        ? 'Checking the link.'
                        : 'Checking the link. To clone a repo can take a few minutes.',
                      problem: false,
                    },
                  ]
                : []),
              ...(trouble ? [{ text: trouble.text, problem: true }] : []),
            ]}
          />
          {trouble?.command && <Command text={trouble.command} />}
          {!first && !website && (
            <More title="What GritShip does with the link">
              <p className="about">{LEAD}</p>
            </More>
          )}
        </div>
      </div>
    </Panel>
  );
}

/** The projects on this Mac, and the form for a new one. */
export function ProjectsScreen({ ai, projects, said, load }: Projects) {
  const [seen, setSeen] = useState<ReadonlyMap<string, Seen>>(new Map());
  const [saved, remember] = useTyped(websiteSetup, '');
  const [repository] = useTyped<RepositorySetup | null>(repositorySetup, null);
  const [returning] = useState(!!repository || !!saved);
  const [adding, setAdding] = useState(!!saved);
  const button = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLDivElement>(null);
  const listed = !!projects?.length;
  const first = projects?.length === 0;
  const connecting = first && ai.models === null;
  const cancel = () => {
    if (saved) remember('');
    setAdding(false);
    button.current?.focus();
  };
  useEffect(
    () =>
      watch(window.gritship, projects?.map(({ name }) => name) ?? [], (name, now) =>
        setSeen((was) =>
          new Map(was).set(name, { facts: null, fault: null, ...was.get(name), ...now }),
        ),
      ),
    [projects],
  );

  return (
    <>
      {first && (
        <Steps
          current={connecting ? 1 : returning ? 3 : 2}
          labels={connecting || returning ? PROJECT_STEPS : undefined}
        />
      )}
      <Head
        title={
          connecting
            ? 'Choose your project'
            : first && returning
              ? 'Review your project'
              : first
                ? 'Add your first project'
                : 'All projects'
        }
      >
        {listed && ai.models !== null && (
          <button
            ref={button}
            type="button"
            className={adding ? 'button' : 'button primary'}
            aria-controls="add-project"
            aria-expanded={adding}
            onClick={() => {
              flushSync(() => setAdding(true));
              form.current?.scrollIntoView({ block: 'center' });
              form.current?.querySelector('input')?.focus({ preventScroll: true });
            }}
            aria-label="Jump to the Add project form"
          >
            Add project
          </button>
        )}
      </Head>
      <Said line={said ? { text: said, problem: true } : null} />
      {projects && projects.length > 0 && <Listed projects={projects} ai={ai} seen={seen} />}
      {!connecting && ai.models === null ? (
        <p className="note">
          Saved projects are available. <a href="#/tools">Connect an AI tool</a> to start new work.
        </p>
      ) : projects === null && !said ? (
        <p className="note" role="status">
          Loading projects…
        </p>
      ) : (
        <div ref={form} id="add-project" hidden={listed && !adding}>
          <Add
            first={first}
            connecting={connecting}
            claudeReady={ai.claude.ready}
            saved={saved}
            remember={remember}
            cancel={listed ? cancel : undefined}
            load={async () => {
              // A first project can be added with a URL warning. Keep it visible after the list loads.
              setAdding(true);
              await load();
            }}
          />
        </div>
      )}
    </>
  );
}
