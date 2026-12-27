import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { AiState } from '../../shared/ai';
import type { Project as Shared } from '../../shared/project';
import type { UsageSummary } from '../../shared/usage';
import { GONE, problem } from './adding';
import { CommandPalette } from './CommandPalette';
import { PreferencesScreen } from './PreferencesScreen';
import { Project } from './Project';
import { ProjectsScreen } from './ProjectsScreen';
import { hashOf, routeOf, screenOf, shown, type Route } from './route';
import { Shell } from './Shell';
import { Outside, Side } from './Sidebar';
import { ToolsScreen } from './ToolsScreen';

const words = (error: unknown) => (error instanceof Error ? error.message : String(error));
const LAST_PROJECT_KEY = 'gritship:last-project';

function readLastProject(): string | null {
  try {
    return window.localStorage.getItem(LAST_PROJECT_KEY);
  } catch {
    return null;
  }
}

function saveLastProject(name: string): void {
  try {
    window.localStorage.setItem(LAST_PROJECT_KEY, name);
  } catch {
    // Storage unavailable; safe to ignore.
  }
}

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
  const [last, setLast] = useState<AiState | null>(null);
  const [fresh, setFresh] = useState<AiState | null>(null);
  // What the tools said last only stands in until they have answered this page.
  const ai = fresh ?? last;
  const [asking, setAsking] = useState<'check' | 'test' | null>('check');
  const [fault, setFault] = useState<string | null>(null);
  const [projects, setProjects] = useState<Shared[] | null>(null);
  const [unlisted, setUnlisted] = useState<string | null>(null);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const ask = useCallback(async (what: 'check' | 'test') => {
    setAsking(what);
    setFault(null);
    try {
      const tools = window.gritship.ai;
      setFresh(await (what === 'test' ? tools.testAgy() : tools.state()));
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

  // The app finds the programs of the Mac while it answers `state` for the first time. Until then
  // `known` is null, so the page asks for nothing else before.
  useEffect(() => {
    void window.gritship.ai
      .known()
      .then(setLast)
      .catch(() => {});
    void ask('check');
  }, [ask]);

  const route = shown(asked, ai, fault !== null);
  const known = ai !== null;
  const answered = fresh !== null;
  const landed = useRef(false);
  useEffect(() => {
    // Wait until projects load on fresh launch so returning users reopen their last project directly.
    if (!known || !route || asked || landed.current) return;
    if (route.at === 'projects' && ai?.models) {
      if (projects === null && !unlisted) return;
      landed.current = true;
      const saved = readLastProject();
      const target =
        (saved && projects?.find(({ name }) => name === saved)?.name) ??
        (projects?.length === 1 ? projects[0]?.name : null);
      if (target) {
        window.location.replace(hashOf({ at: 'project', name: target, place: { on: 'overview' } }));
        return;
      }
    } else {
      landed.current = true;
    }
    window.location.replace(hashOf(route));
  }, [known, route, asked, ai?.models, projects, unlisted]);
  // A project is a folder, and the user can add or remove one by hand.
  useEffect(() => {
    if (known) void load();
  }, [known, load, route?.at]);
  useEffect(() => {
    // Not from what the tools said last: the page asks them already then.
    if (!answered || route?.at !== 'tools') return;
    void window.gritship.usage
      .known()
      .then(setUsage)
      .catch(() => {});
    // What a tool says of its weekly limit changes with each job, so each look at the screen
    // asks again. Without an answer, the screen keeps what it had.
    void window.gritship.ai
      .state()
      .then(setFresh)
      .catch(() => {});
  }, [answered, route?.at]);
  useArrival(route && screenOf(route));

  const activeProject =
    route?.at === 'project' ? (projects?.find(({ name }) => name === route.name) ?? null) : null;
  const activeProjectName = activeProject?.name ?? null;
  useEffect(() => {
    if (activeProjectName) saveLastProject(activeProjectName);
  }, [activeProjectName]);

  // Global macOS keyboard shortcuts: ⌘K palette, ⌘, preferences, ⌘N new task, ⌘1-5 project tabs.
  useEffect(() => {
    if (!ai?.models) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 'k') {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }
      if (key === ',') {
        event.preventDefault();
        setPaletteOpen(false);
        window.location.hash = hashOf({ at: 'preferences' });
        return;
      }
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!activeProject) return;
      const p = activeProject.name;
      if (key === 'n') {
        event.preventDefault();
        window.location.hash = hashOf({ at: 'project', name: p, place: { on: 'new-task' } });
      } else if (key === '1') {
        event.preventDefault();
        window.location.hash = hashOf({ at: 'project', name: p, place: { on: 'overview' } });
      } else if (key === '2') {
        event.preventDefault();
        window.location.hash = hashOf({
          at: 'project',
          name: p,
          place: { on: 'tasks', tab: 'open' },
        });
      } else if (key === '3' && activeProject.repo) {
        event.preventDefault();
        window.location.hash = hashOf({ at: 'project', name: p, place: { on: 'changes' } });
      } else if (key === '4') {
        event.preventDefault();
        window.location.hash = hashOf({
          at: 'project',
          name: p,
          place: { on: 'drafts', tab: 'waiting', id: null },
        });
      } else if (key === '5') {
        event.preventDefault();
        window.location.hash = hashOf({
          at: 'project',
          name: p,
          place: { on: 'activity', who: null },
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ai?.models, activeProject]);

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
  const palette = (
    <CommandPalette
      open={paletteOpen}
      projects={projects ?? []}
      activeProject={activeProject}
      close={() => setPaletteOpen(false)}
    />
  );

  if (!ai || route.at === 'tools') {
    return (
      <>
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
        {palette}
      </>
    );
  }

  if (route.at === 'preferences') {
    return (
      <>
        <Shell side={<Outside at={null} />}>
          <PreferencesScreen ai={ai} />
        </Shell>
        {palette}
      </>
    );
  }

  const open = route.at === 'project' ? route : null;
  const project = projects?.find(({ name }) => name === open?.name);
  if (open && project) {
    return (
      <>
        <Project key={project.name} project={project} ai={ai} place={open.place} />
        {palette}
      </>
    );
  }
  // The list is there in a moment, and until then nobody knows whether it has this project.
  if (open && !projects && !unlisted) return <Shell side={<Side />}>{null}</Shell>;
  return (
    <>
      <Shell side={<Outside at="projects" />}>
        <ProjectsScreen
          ai={ai}
          projects={projects}
          said={unlisted ?? (open ? GONE : null)}
          load={load}
        />
      </Shell>
      {palette}
    </>
  );
}
