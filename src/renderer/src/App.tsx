import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { AiState } from '../../shared/ai';
import type { Project as Shared } from '../../shared/project';
import type { UsageSummary } from '../../shared/usage';
import { GONE, problem } from './adding';
import { CommandPalette } from './CommandPalette';
import { words } from './desk';
import { meant } from './keys';
import { PreferencesScreen } from './PreferencesScreen';
import { Project } from './Project';
import { ProjectsScreen } from './ProjectsScreen';
import { hashOf, routeOf, screenOf, shown, type Route } from './route';
import { Shell } from './Shell';
import { Outside, Side } from './Sidebar';
import { ToolsScreen, type ToolRequest } from './ToolsScreen';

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
  const [asking, setAsking] = useState<ToolRequest | null>('check');
  const [fault, setFault] = useState<string | null>(null);
  const [projects, setProjects] = useState<Shared[] | null>(null);
  const [unlisted, setUnlisted] = useState<string | null>(null);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const latest = useRef(0);
  const ask = useCallback(async (what: ToolRequest | 'refresh') => {
    const turn = ++latest.current;
    // A background refresh leaves the controls available. A later request takes its place.
    setAsking(what === 'refresh' ? null : what);
    setFault(null);
    try {
      const tools = window.gritship.ai;
      if (what === 'enableCodex' || what === 'disableCodex') {
        await tools.codex(what === 'enableCodex');
        if (turn !== latest.current) return;
      }
      const now = await (what === 'test' ? tools.testAgy() : tools.state());
      if (turn === latest.current) setFresh(now);
    } catch (error) {
      if (turn === latest.current) setFault(`The tools could not be checked: ${words(error)}`);
    } finally {
      if (turn === latest.current) setAsking(null);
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

  const savedProjects = !!projects?.length;
  const route = shown(asked, ai, fault !== null, savedProjects, projects?.length === 0);
  const known = ai !== null;
  const answered = fresh !== null;
  const landed = useRef(false);
  useEffect(() => {
    // Wait until projects load on fresh launch so returning users reopen their last project directly.
    if (!known || !route || asked || landed.current || (!projects && !unlisted)) return;
    if (route.at === 'projects') {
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
    // Weekly limits can change with each job. On entry, refresh only if a check or test
    // isn't already bringing back a new answer.
    if (asking === null) void ask('refresh');
  }, [answered, route?.at, ask]);
  useArrival(route && screenOf(route));

  const activeProject =
    route?.at === 'project' ? (projects?.find(({ name }) => name === route.name) ?? null) : null;
  const activeProjectName = activeProject?.name ?? null;
  useEffect(() => {
    if (activeProjectName) saveLastProject(activeProjectName);
  }, [activeProjectName]);

  // Global macOS keyboard shortcuts: ⌘K palette, ⌘, preferences, ⌘N new task, ⌘1-5 project tabs.
  useEffect(() => {
    if (!ai?.models && !savedProjects) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      const asks = meant(event, typing, activeProject);
      if (!asks) return;
      event.preventDefault();
      // A key that is held comes again and again. The palette would open and shut with each one.
      if (event.repeat) return;
      if (asks === 'palette') {
        setPaletteOpen((prev) => !prev);
        return;
      }
      setPaletteOpen(false);
      window.location.hash = asks;
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ai?.models, activeProject, savedProjects]);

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

  if (!route || (!asked && ai && !ai.models && projects === null && !unlisted)) {
    return (
      <Shell side={<Side />}>
        <p className="note" role="status">
          Looking for the AI tools on this Mac…
        </p>
      </Shell>
    );
  }
  const openPalette = () => setPaletteOpen(true);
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
        <Shell
          openPalette={ai?.models || savedProjects ? openPalette : undefined}
          side={<Outside at="tools" alone={!ai?.models && !savedProjects} />}
        >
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
        <Shell openPalette={openPalette} side={<Outside at={null} />}>
          <PreferencesScreen ai={ai} />
        </Shell>
        {palette}
      </>
    );
  }

  const open = route.at === 'project' ? route : null;
  if (open && activeProject && projects) {
    return (
      <>
        <Project
          key={activeProject.name}
          openPalette={openPalette}
          project={activeProject}
          projects={projects}
          ai={ai}
          place={open.place}
        />
        {palette}
      </>
    );
  }
  // The list is there in a moment, and until then nobody knows whether it has this project.
  if (open && !projects && !unlisted) return <Shell side={<Side />}>{null}</Shell>;
  return (
    <>
      <Shell openPalette={openPalette} side={<Outside at="projects" />}>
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
