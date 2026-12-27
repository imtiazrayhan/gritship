// What the overview says of the first run of a new project. Words only, so they can be tested
// without a window.
import type { Worker } from '../../shared/board';
import type { Forge } from '../../shared/forge';
import type { First } from '../../shared/helm';
import type { AgentId } from '../../shared/profile';
import type { Project } from '../../shared/project';
import type { Line } from './beaconing';
import type { Run } from './counting';
import type { Facts, State } from './desk';
import type { Place } from './route';
import { count } from './planning';
import { caution, goes, TAKES, WRITES } from './steering';
import { brief, joined } from './surveying';
import { found, line } from './telling';

/**
 * The first run of a project as the page knows it, or null when none goes on. After a reading that
 * failed there is none: the overview then says why, and has the button for the next one.
 */
export function firstRun({ facts, doing, said }: State): First | null {
  const { profile, helm } = facts;
  if (said.read && !profile?.found) return null;
  // The user had the project read, and the page has not heard from Helm since.
  const pressed = doing.read === 'read' && profile?.starts;
  return helm?.first ?? (pressed ? { now: 'reading', read: false } : null);
}

/** One step of the first run. */
export interface Step {
  who: 'reading' | 'radar' | 'beacon' | 'signal' | 'forge';
  /** What the step came to, what goes on in it, or what it is for. */
  text: string;
  state: 'Done' | 'Failed' | 'Working' | 'Next' | 'Skipped' | 'Waits for you';
  /** What its row opens. Null while GritShip did not read the project: no other screen shows anything then. */
  place: Place | null;
}

/** What each agent does, said until it did it. */
const DOES = {
  radar: 'Looks at the product and adds what is worth doing as tasks.',
  beacon: 'Finds search improvements and pages that are missing, and adds them as tasks.',
  signal: 'Finds people who are worth an email and writes a draft for each.',
  forge: 'Changes the code for one task on a branch of its own.',
};

/** The agents as the reading names them. */
const IDS = {
  board: 'radar',
  coder: 'forge',
  growth: 'beacon',
  outreach: 'signal',
} as const satisfies Record<AgentId, Step['who']>;

/** The agents that did not start, because the reading does not suggest them. */
const unsuggested = ({ profile, helm }: Facts) =>
  (profile?.found?.agents ?? []).filter(({ id, fits }) => !fits && !helm?.[IDS[id]].on);

/** Said when an agent was left out. Why it was is in Settings, beside what the reading says of each. */
export function leftOut(facts: Facts): Line | null {
  const names = unsuggested(facts).map(({ name }) => name);
  if (!names.length) return null;
  return {
    text: `The reading does not suggest ${joined(names)}, so ${names.length === 1 ? 'it does' : 'they do'} not start. Settings says why.`,
    problem: false,
  };
}

/** The steps of the first run in their order. An agent that does not start has none. */
export function steps(first: First, facts: Facts, project: Project): Step[] {
  const { beacon: tends, forge, helm, profile } = facts;
  const out = unsuggested(facts).map(({ id }) => IDS[id]);
  const { read, radar, beacon, signal } = first;
  // The user is asked before Forge starts. Until the project was read, nobody knows of any other case.
  const owed = helm?.asks !== undefined || !read;
  const at = (who: Step['who']) => (first.now === who ? 'Working' : 'Next');
  /** What an agent does on a task. The user can have it work on one before its turn. */
  const works = ({ task, step }: Forge, worker: Worker) => ({
    text: `Works on task ${task}. ${goes(step, worker)}.`,
    state: 'Working' as const,
  });
  /** `run` is null for an agent that Helm had no reason to start, and is not there before its turn is over. */
  const step = (who: 'radar' | 'beacon' | 'signal', run: Run | null | undefined): Step => {
    const own: Place = { on: 'agent', who };
    const place = read ? own : null;
    if (run === undefined) return { who, text: DOES[who], state: at(who), place };
    if (run === null) return { who, text: 'Did not run.', state: 'Skipped', place };
    return run.ran.ok
      ? { who, text: brief(run, facts), state: 'Done', place: line(run, facts).place ?? own }
      : { who, text: found(run), state: 'Failed', place };
  };

  const all: Step[] = [
    {
      who: 'reading',
      text:
        (read && profile?.found?.about) ||
        (project.repo ? 'An AI reads the files of the repo.' : 'Claude Code reads the website.'),
      state: read ? 'Done' : at('reading'),
      // What GritShip understood stands there, for the user to correct.
      place: read ? { on: 'settings' } : null,
    },
    // As the log has them. A run that could not begin is in no log, and is told of only here.
    step('radar', radar && { did: 'ran', who: 'radar', at: radar.at, ran: radar }),
    {
      ...step('beacon', beacon && { did: 'ran', who: 'beacon', at: beacon.at, ran: beacon }),
      ...(tends?.work && {
        ...works(tends.work, 'beacon'),
        place: read ? { on: 'agent', who: 'beacon' } : null,
      }),
    },
    step('signal', signal && { did: 'sought', who: 'signal', at: signal.at, ran: signal }),
    ...(project.repo && (owed || forge.task !== null || helm?.forge.on)
      ? [
          {
            who: 'forge',
            ...(forge.task !== null
              ? works(forge, 'forge')
              : owed
                ? {
                    text: 'Changes the code for one task at a time. It waits for your answer.',
                    state: first.over ? 'Waits for you' : 'Next',
                  }
                : { text: DOES.forge, state: at('forge') }),
            place: read ? { on: 'agent', who: 'forge' } : null,
          } satisfies Step,
        ]
      : []),
  ];
  return all.filter(({ who }) => !out.some((one) => one === who));
}

/** Said above the steps: what goes on, and that nobody has to wait for it. */
export function meanwhile({ now, over }: First): Line {
  const text = over
    ? 'The agents that find work are done. Forge waits for your answer.'
    : now === null
      ? 'This project waits for its turn. GritShip works for two projects at a time, and it works for two others now.'
      : 'One step begins when the one before it ended. Each can take a few minutes. You can leave this screen, and the work goes on.';
  return { text, problem: false };
}

/**
 * The question whether Forge starts the work of a new project, and Beacon the content work where
 * Helm has it run: a title, what follows from a yes, who starts, and where to change it later. Null
 * while nobody is asked, and until the page knows how far a change goes.
 */
export function question({
  board,
  helm,
  release,
}: Facts): { title: string; lines: Line[]; who: 'Forge' | 'both'; later: string } | null {
  if (!helm?.asks || !board || !release) return null;
  const { forge, pace } = helm;
  const plain = (text: string): Line => ({ text, problem: false });
  const found = board.tasks.filter(({ by }) => by !== 'you').length;
  const open = board.tasks.filter(({ closed }) => !closed).length;
  const have = found
    ? `Your agents found ${count(found)}.`
    : `The list has ${open === 1 ? 'one open task' : `${open} open tasks`}.`;
  const takes =
    forge.next === null
      ? `There is no task that Forge can do alone now. It takes the next one that it can, up to ${pace.day} a day.`
      : `Forge takes the most important task that it can do alone now, and then up to ${pace.day} a day.`;
  const both = helm.beacon.on;
  const writes = both
    ? ` Beacon does the same with the content tasks, such as a page or a title, with up to ${pace.day} a day of its own.`
    : '';
  const pushes = `When no check fails because of a change, ${both ? 'Forge or Beacon' : 'Forge'} pushes a branch to GitHub`;
  return {
    title: 'Start the work?',
    lines: [
      plain(`${have} ${takes}${writes} This is on your AI plan.`),
      // The user can have switched the release on already. Then a change does not stop there.
      ...(release.on
        ? [plain(`${pushes}.`), caution(release.url, release.script)]
        : [plain(`${pushes} and opens a pull request. Nothing is merged.`)]),
    ],
    who: both ? 'both' : 'Forge',
    later: `You can change this later with the switch "${TAKES}" on the screen of Forge${both ? `, and "${WRITES}" on the screen of Beacon` : ''}.`,
  };
}
