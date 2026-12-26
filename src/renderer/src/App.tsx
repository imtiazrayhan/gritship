import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { AiState } from '../../shared/ai';
import type { Project as Shared } from '../../shared/project';
import type { UsageSummary } from '../../shared/usage';
import { GONE, problem } from './adding';
import { Project } from './Project';
import { ProjectsScreen } from './ProjectsScreen';
import { hashOf, routeOf, screenOf, shown, type Route } from './route';
import { Shell } from './Shell';
import { Outside, Side } from './Sidebar';
import { ToolsScreen } from './ToolsScreen';

const words = (error: unknown) => (error instanceof Error ? error.message : String(error));

const listen = (heard: () => void) => {
  window.addEventListener('hashchange', heard);
  return () => window.removeEventListener('hashchange', heard);
};

/** Where the user is. Null when the app was just opened, and the address names no screen. */
function useRoute(): Route | null {
  const hash = useSyncExternalStore(listen, () => window.location.hash);
  return /^#?\/?$/.test(hash) ? null : routeOf(hash);
}

/**
 * A new screen starts at its top, and a screen reader starts at its title. A tab is no new screen,
 * and neither is the first one: `screen` is null before it.
 */
function useArrival(screen: string | null) {
  const last = useRef(screen);
  useEffect(() => {
    const before = last.current;
    last.current = screen;
    if (before === null || before === screen) return;
    window.scrollTo(0, 0);
    document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
  }, [screen]);
}

export function App() {
  const asked = useRoute();
  const [ai, setAi] = useState<AiState | null>(null);
  const [asking, setAsking] = useState<'check' | 'test' | null>('check');
  const [fault, setFault] = useState<string | null>(null);
  const [projects, setProjects] = useState<Shared[] | null>(null);
  const [unlisted, setUnlisted] = useState<string | null>(null);
  const [usage, setUsage] = useState<UsageSummary | null>(null);

  const ask = useCallback(async (what: 'check' | 'test') => {
    setAsking(what);
    setFault(null);
    try {
      const tools = window.gritship.ai;
      setAi(await (what === 'test' ? tools.testAgy() : tools.state()));
    } catch (error) {
      setFault(`The tools could not be checked: ${words(error)}`);
    } finally {
      setAsking(null);
    }
  }, []);
  const load = useCallback(async () => {
    try {
      setProjects(await window.gritship.projects.list());
      setUnlisted(null);
    } catch (error) {
      setUnlisted(problem('failed', words(error)).text);
    }
  }, []);

  // The app finds the programs of the Mac while it answers this one, so nothing is asked before.
  useEffect(() => void ask('check'), [ask]);

  const route = shown(asked, ai, fault !== null);
  const known = ai !== null;
  useEffect(() => {
    // An address that names nothing gets this place, so a tool that gets ready does not change the
    // screen of a new user. One that names a place stays, and leads there once a tool is ready.
    if (known && route && !asked) window.location.replace(hashOf(route));
  });
  // A project is a folder, and the user can add or remove one by hand.
  useEffect(() => {
    if (known) void load();
  }, [known, load, route?.at]);
  useEffect(() => {
    if (!known || route?.at !== 'tools') return;
    void window.gritship.usage
      .known()
      .then(setUsage)
      .catch(() => {});
  }, [known, route?.at]);
  useArrival(route && screenOf(route));

  const lastFocus = useRef(0);
  // Automatically re-check AI tools when returning from Terminal during setup.
  useEffect(() => {
    if (route?.at !== 'tools' || ai?.models || asking !== null) return;
    const onFocus = () => {
      const now = Date.now();
      if (now - lastFocus.current < 2_000) return;
      lastFocus.current = now;
      void ask('check');
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [route?.at, ai?.models, asking, ask]);

  if (!route) {
    return (
      <Shell side={<Side />}>
        <p className="note" role="status">
          Looking for the AI tools on this Mac…
        </p>
      </Shell>
    );
  }
  if (!ai || route.at === 'tools') {
    return (
      <Shell side={<Outside at="tools" alone={!ai?.models} />}>
        <ToolsScreen
          ai={ai}
          asking={asking}
          said={fault}
          ask={(what) => void ask(what)}
          hasProjects={projects === null ? true : projects.length > 0}
          usage={usage}
        />
      </Shell>
    );
  }

  const open = route.at === 'project' ? route : null;
  const project = projects?.find(({ name }) => name === open?.name);
  if (open && project) {
    return <Project key={project.name} project={project} ai={ai} place={open.place} />;
  }
  // The list is there in a moment, and until then nobody knows whether it has this project.
  if (open && !projects && !unlisted) return <Shell side={<Side />}>{null}</Shell>;
  return (
    <Shell side={<Outside at="projects" />}>
      <ProjectsScreen
        ai={ai}
        projects={projects}
        said={unlisted ?? (open ? GONE : null)}
        load={load}
      />
    </Shell>
  );
}
