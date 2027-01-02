import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Screen } from './desk';
import { Icon } from './Icon';
import { spot, useTyped } from './typed';
import { Head, nameOf, roleOf } from './Parts';
import { PulsePanel } from './PulsePanel';
import { FIVE, hashOf, to, type Place, type Who } from './route';
import { SCREENS } from './Sidebar';
import { atWork, lately } from './surveying';
import { drawNetwork, network } from './network';
import './harbor.css';

type Member = Who | 'pulse' | 'sentinel';

function members({ desk: { project }, state }: Pick<Screen, 'desk' | 'state'>) {
  const { agents, helm, forge, beacon } = state.facts;
  const member = (who: Member) => {
    const active = who !== 'pulse' && who !== 'sentinel' && atWork(who, state);
    const custom = agents?.agents.find((one) => one.id === who);
    const role =
      who === 'pulse'
        ? 'Organic search'
        : who === 'sentinel'
          ? 'PR review'
          : (roleOf(who) ?? 'Custom agent');
    const name =
      who === 'pulse'
        ? 'Pulse'
        : who === 'sentinel'
          ? 'Sentinel'
          : typeof who === 'number'
            ? (custom?.name ?? 'Agent')
            : nameOf(who);
    let status = active ? 'Working' : 'Ready';
    let detail: string;
    let place: Place;
    if (who === 'pulse') {
      place = { on: 'pulse' };
      status = 'Search Console';
      detail = 'Compare clicks, impressions and search positions across weeks.';
    } else if (who === 'sentinel') {
      place = { on: 'pulls' };
      const policy = helm?.sentinel;
      status = !project.repo
        ? 'No repository'
        : policy?.github === false
          ? 'GitHub off'
          : policy
            ? { off: 'Off', assisted: 'Assisted', autonomous: 'Autonomous', review: 'Review' }[
                policy.mode
              ]
            : 'PR review';
      detail = policy?.latest
        ? `Last decision on PR #${policy.latest.number}`
        : 'Review pull requests and check what is holding up a merge.';
    } else {
      place = { on: 'agent', who };
      if (who === 'helm' && helm && !helm.on && !active) status = 'Paused';
      if (who === 'forge' && !project.repo) status = 'No repository';
      detail = custom?.assignment || lately(who, state, project) || role;
    }
    const task = who === 'forge' ? forge.task : who === 'beacon' ? beacon?.work?.task : null;
    const drafts =
      who === 'signal' ? state.facts.signal?.drafts.filter((d) => !d.closed).length : 0;
    let caption = status === 'Ready' || who === 'pulse' ? role : status;
    if (task) caption = `Working on #${task}`;
    else if (active) caption = 'Working';
    else if (
      who === 'sentinel' &&
      project.repo &&
      helm?.sentinel?.latest &&
      helm.sentinel.github &&
      helm.sentinel.mode !== 'off'
    )
      caption = `PR #${helm.sentinel.latest.number}`;
    else if (drafts) caption = drafts === 1 ? '1 draft ready' : `${drafts} drafts ready`;
    return {
      who,
      name,
      role,
      active,
      detail,
      status,
      caption,
      href: to(project.name, place),
      tone: typeof who === 'number' ? 'own' : who,
    };
  };
  return [
    ...network.map(([who]) => member(who)),
    ...(agents?.agents ?? []).map(({ id }) => member(id)),
  ];
}

type Person = ReturnType<typeof members>[number];
function crest(person: Person) {
  return (
    <span className="crest" aria-hidden="true">
      {person.tone === 'own' ? (
        person.name[0]?.toUpperCase()
      ) : (
        <span className={`dot ${person.tone}`} />
      )}
    </span>
  );
}
function tone(person: Person): CSSProperties {
  return { '--tone': `var(--${person.tone})` } as CSSProperties;
}

function Orbit({ moving, active }: { moving: boolean; active: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const seconds = useRef(0);
  useEffect(() => {
    const node = canvas.current!;
    const context = node.getContext('2d');
    if (!context) return;
    let frame = 0;
    let previous = 0;
    let visible = false;
    let draw: ((time: number) => void) | undefined;
    function tick(now: number) {
      if (!previous || now - previous >= 1000 / 30 - 1) {
        if (previous) seconds.current += Math.min(0.1, (now - previous) / 1000);
        previous = now;
        draw?.(seconds.current);
      }
      frame = requestAnimationFrame(tick);
    }
    function sync() {
      cancelAnimationFrame(frame);
      previous = 0;
      if (moving && visible && !document.hidden && draw) frame = requestAnimationFrame(tick);
    }
    const size = new ResizeObserver(() => {
      const { width, height } = node.getBoundingClientRect();
      if (!width || !height) return;
      const scale = Math.min(window.devicePixelRatio, 2);
      node.width = Math.round(width * scale);
      node.height = Math.round(height * scale);
      context.setTransform(scale, 0, 0, scale, 0, 0);
      draw = drawNetwork(context, width, height, active.split(','));
      draw(seconds.current);
      sync();
    });
    const sight = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting;
      sync();
    });
    size.observe(node);
    sight.observe(node);
    document.addEventListener('visibilitychange', sync);
    return () => {
      cancelAnimationFrame(frame);
      size.disconnect();
      sight.disconnect();
      document.removeEventListener('visibilitychange', sync);
    };
  }, [moving, active]);
  return <canvas ref={canvas} aria-hidden="true" />;
}

export function TeamMap(screen: Pick<Screen, 'desk' | 'state'> & { clicks: number | null }) {
  const { name } = screen.desk.project;
  const [map, setMap] = useTyped<boolean>(spot(name, 'map'), true);
  const [motionChoice, choose] = useTyped<boolean | null>(spot(name, 'motion'), null);
  const [animate, setAnimate] = useState(false);
  const moving = motionChoice ?? animate;
  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => {
      choose(null);
      setAnimate(!motion.matches);
    };
    setAnimate(!motion.matches);
    motion.addEventListener('change', apply);
    return () => motion.removeEventListener('change', apply);
  }, []);
  const people = members(screen);
  const pulse = people.find((p) => p.who === 'pulse');
  if (pulse && screen.clicks !== null) {
    pulse.caption =
      screen.clicks.toLocaleString() + (screen.clicks === 1 ? ' search click' : ' search clicks');
    pulse.detail = 'Clicks during the latest seven days reported by Search Console';
  }
  const working = people.filter((p) => p.active);
  const label = moving ? 'Pause animation' : 'Play animation';
  return (
    <>
      <div className="harbor-title">
        <div>
          <h2>{name}</h2>
          <a href={to(name, { on: 'team' })}>
            {working.length === 1 ? '1 agent' : `${working.length} agents`} working · View team{' '}
          </a>{' '}
          <a href={to(name, { on: 'progress' })}>
            · Progress <span aria-hidden="true">›</span>
          </a>
        </div>
        <div className="map-tools">
          {map && (
            <button type="button" title={label} aria-label={label} onClick={() => choose(!moving)}>
              <Icon name={moving ? 'pause' : 'play'} size={17} />
            </button>
          )}
          <div className="segmented" role="group" aria-label="Team display">
            <button type="button" aria-pressed={map} onClick={() => setMap(true)}>
              <Icon name="orbit" />
              Map
            </button>
            <button type="button" aria-pressed={!map} onClick={() => setMap(false)}>
              <Icon name="list" />
              List
            </button>
          </div>
        </div>
      </div>
      <div className={map ? 'network' : 'roster'} role="group" aria-label="Project team">
        {map && <Orbit moving={moving} active={working.map((p) => p.who).join(',')} />}
        {people.slice(0, map ? network.length : people.length).map((person, i) => {
          const point = network[i];
          const style =
            map && point
              ? { ...tone(person), left: point[1] * 100 + '%', top: point[2] * 100 + '%' }
              : tone(person);
          return (
            <a
              key={person.who}
              className="crew"
              style={style}
              href={person.href}
              title={person.detail}
            >
              {crest(person)}
              <strong>{person.name}</strong>
              <span className="role-note">{map ? person.caption : person.role}</span>
              {!map && (
                <>
                  <span className="roster-note">{person.status}</span>
                  <Icon name="right" />
                </>
              )}
            </a>
          );
        })}
      </div>
    </>
  );
}

const order = (who: Member) =>
  typeof who === 'number' ? 7 : [...FIVE, 'pulse', 'sentinel'].indexOf(who);

export function TeamScreen(screen: Screen) {
  const { name } = screen.desk.project;
  return (
    <>
      <Head title="Agents" sub="Choose a teammate to see its work, schedule and directions.">
        <a className="button primary" href={to(name, { on: 'new-agent' })}>
          <Icon name="add" />
          Add agent
        </a>
      </Head>
      <div className="team-grid">
        {members(screen)
          .sort((a, b) => order(a.who) - order(b.who))
          .map((person) => (
            <a key={person.who} className="crew" style={tone(person)} href={person.href}>
              <div>
                {crest(person)}
                <div>
                  <h2>{person.name}</h2>
                  <span>{person.role}</span>
                </div>
                <small className={person.active ? 'working' : undefined}>{person.status}</small>
              </div>
              <p>{person.detail}</p>
              <footer>
                View details <Icon name="right" />
              </footer>
            </a>
          ))}
      </div>
    </>
  );
}

export function PulseScreen({
  desk: {
    project: { name },
  },
  state,
}: Screen) {
  return (
    <>
      <Head
        title="Pulse"
        sub="Organic search performance from Google Search Console."
        back={{ text: 'Agents', href: to(name, { on: 'team' }) }}
      >
        <a className="button" href={to(name, { on: 'settings', connect: 'search' })}>
          Search Console settings
        </a>
      </Head>
      <PulsePanel name={name} settings expand tasks={state.facts.board?.tasks ?? []} />
    </>
  );
}

export function Screens({ desk, state }: Screen) {
  const { name, repo } = desk.project;
  const link = (label: string, place: Place) => (
    <a key={label} href={to(name, place)}>
      {label}
      <Icon name="right" />
    </a>
  );
  return (
    <>
      <Head title="All screens" sub={name} />
      <div className="directory">
        <section>
          <h2>Project</h2>
          {link('Today', { on: 'overview' })}
          {link('Review queue', { on: 'studio' })}
          {link('Progress', { on: 'progress' })}
          {SCREENS.filter(
            (s) =>
              s.place.on !== 'overview' &&
              (repo || (s.place.on !== 'changes' && s.place.on !== 'pulls')),
          ).map((s) => link(s.name, s.place))}
          {link('Add task', { on: 'new-task' })}
        </section>
        <section>
          <h2>Team</h2>
          {link('All agents', { on: 'team' })}
          {members({ desk, state })
            .filter((p) => repo || p.who !== 'sentinel')
            .map((p) => (
              <a key={p.who} href={p.href} style={tone(p)}>
                {crest(p)}
                {p.name}
                <Icon name="right" />
              </a>
            ))}
          {link('Add agent', { on: 'new-agent' })}
        </section>
        <section>
          <h2>Settings</h2>
          {link('Project settings', { on: 'settings' })}
          {!!state.facts.profile?.found?.agents?.length &&
            link('Agent settings', { on: 'settings', tab: 'agents' })}
          {link('Metrics', { on: 'settings', tab: 'metrics' })}
          {link('Connections', { on: 'settings', tab: 'connections' })}
          <h2>GritShip</h2>
          <a href={hashOf({ at: 'projects' })}>
            All projects
            <Icon name="right" />
          </a>
          <a href={hashOf({ at: 'tools' })}>
            AI tools
            <Icon name="right" />
          </a>
          <a href={hashOf({ at: 'preferences' })}>
            Preferences
            <Icon name="right" />
          </a>
        </section>
      </div>
    </>
  );
}
