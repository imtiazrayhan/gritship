// What the overview says of the first run of a new project. Words only, so they can be tested
// without a window.
import type { First } from '../../shared/helm';
import type { AgentId } from '../../shared/profile';
import type { Project } from '../../shared/project';
import type { Line } from './beaconing';
import type { Run } from './counting';
import type { Facts, State } from './desk';
import type { Place } from './route';
import { goes } from './steering';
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
  state: 'Done' | 'Failed' | 'Working' | 'Next' | 'Skipped';
  /** What its row opens. Null while GritShip did not read the project: no other screen shows anything then. */
  place: Place | null;
}

/** What each agent does, said until it did it. */
const DOES = {
  radar: 'Looks at the product and adds what is worth doing as tasks.',
  beacon: 'Finds search improvements and adds them as tasks.',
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
  const { forge, profile } = facts;
  const out = unsuggested(facts).map(({ id }) => IDS[id]);
  const { read, radar, beacon, signal } = first;
  const at = (who: Step['who']) => (first.now === who ? 'Working' : 'Next');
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
    step('beacon', beacon && { did: 'ran', who: 'beacon', at: beacon.at, ran: beacon }),
    step('signal', signal && { did: 'sought', who: 'signal', at: signal.at, ran: signal }),
    ...(project.repo
      ? [
          {
            who: 'forge',
            text:
              forge.task === null
                ? DOES.forge
                : `Works on task ${forge.task}. ${goes(forge.step)}.`,
            // The user can have it work on a task before its turn.
            state: forge.task === null ? at('forge') : 'Working',
            place: read ? { on: 'agent', who: 'forge' } : null,
          } satisfies Step,
        ]
      : []),
  ];
  return all.filter(({ who }) => !out.some((one) => one === who));
}

/** Said above the steps: what goes on, and that nobody has to wait for it. */
export function meanwhile({ now }: First, project: Project): Line {
  const text =
    now === null
      ? 'This project waits for its turn. GritShip does one job at a time, and it works for another project now.'
      : `One step begins when the one before it ended. Each can take a few minutes${project.repo ? ', and Forge can take longer' : ''}. You can leave this screen, and the work goes on.`;
  return { text, problem: false };
}
