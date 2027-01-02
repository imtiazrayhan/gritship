// What the screen of one project says about Beacon, the agent that finds search improvements
// for pages that exist, and then looks for pages that the product lacks. Words only, so they can
// be tested without a window.
import type { AiState } from '../../shared/ai';
import type { TopicLimits } from '../../shared/beacon';
import type { Board, Listed, Ran, Unrun } from '../../shared/board';
import type { Project } from '../../shared/project';
import { foreign } from '../../shared/strangers';
import { called } from './owning';
import { count, moment, reason as radars } from './planning';
import { toolName, blocked } from './reading';

/** What the screen knows at the moment when it speaks of Beacon. */
export interface Now {
  project: Project;
  ai: AiState;
  board: Board;
  /** How the last run of Beacon ended, or why it did not start. Null when Beacon never ran. */
  last: Ran | null;
  /** How its last look for new pages ended, or why it did not begin. Null when none ever began. */
  topics: Ran | null;
  /** The numbers that hold for the look for new pages. */
  limits: TopicLimits;
  research?: boolean;
  automaticSEO?: boolean;
  /** True in full autonomy, where Helm has Beacon write the pages that a search proposed. */
  full?: boolean;
  /** True while Beacon runs. */
  atWork: boolean;
  /** True while Radar runs. */
  radar: boolean;
  /** True while Signal runs. */
  signal: boolean;
  /** The agent of the user's own that runs, by its name, or null. */
  own: string | null;
  /** True while GritShip reads the project. */
  reading: boolean;
  /** What went wrong when the screen asked the app for a run, if anything did. */
  fault: string | null;
}

/** One line of what the screen says. `problem` is true for a line that tells of a fault. */
export interface Line {
  text: string;
  problem: boolean;
}

/** What the button of Beacon says. */
export function offer(atWork: boolean): string {
  return atWork ? 'Beacon is at work…' : 'Run Beacon now';
}

/**
 * Why one of these agents waits for another. The screen starts one run at a time: two at once
 * would draw on the AI plan of the user in the same minutes.
 */
export function turns(waits: 'Radar' | 'Beacon' | 'Signal', works: string): string {
  return `${waits} waits while ${works} is at work: one run at a time spares your AI plan.`;
}

/** Why Beacon cannot run now, or null when it can. What does not pass by itself is named first. */
export function halt({ project, ai, board, radar, signal, own, reading }: Now): string | null {
  // Beacon reads the project as Radar does, so the same things stand in its way.
  const unread = blocked(project, ai);
  if (unread) return unread;
  if (board.room === 0) {
    const open = board.tasks.filter((task) => !task.closed).length;
    return `The board is full: it holds ${open} open tasks. Close some, and Beacon can add more.`;
  }
  if (radar) return turns('Beacon', 'Radar');
  if (signal) return turns('Beacon', 'Signal');
  if (own) return turns('Beacon', called(own));
  // A reading replaces what the agents work from, so Beacon waits for it like Radar and Forge.
  return reading ? 'Beacon waits while GritShip reads the project.' : null;
}

/** What a run does, said before the user starts one. `room` is the number of tasks that it may add. */
export function pledge(project: Project, room: number): string {
  const work = `adds up to ${count(room)} to improve existing pages in search results.`;
  const check = 'GritShip first checks robots.txt, the sitemap and sample pages without AI.';
  return project.repo
    ? `Beacon reviews the latest code and ${work} This step edits no files, runs no repo commands and skips web searches. With a live URL, ${check} Allow a few minutes on your AI plan.`
    : `Claude Code reads only this website. Beacon ${work} ${check} Allow a few minutes on your Claude plan.`;
}

const pages = (count: number) => (count === 1 ? 'one page' : `${count} pages`);

/** Said where only Claude Code can do the second part of a run. */
const NO_SEARCH = 'Only Claude Code can search the web, and Claude Code is not ready.';

/**
 * What the second part of a run does, said before the user starts one: the look for pages that
 * the product lacks. When that part would not begin, it says why. A page that Beacon proposed
 * is a task of Beacon that waits for the user, and no other task of Beacon does. In full autonomy
 * only a page that needs the user waits.
 */
export function seeks({
  ai,
  board,
  limits,
  research,
  automaticSEO,
  full,
}: Pick<Now, 'ai' | 'board' | 'limits' | 'research' | 'automaticSEO' | 'full'>): string {
  if (automaticSEO && !research && !full)
    return 'Automatic SEO can also propose new pages from repository evidence. Beacon skips the web search.';
  if (research && !ai.claude.ready)
    return 'Source research needs Claude Code. The local review can still run.';
  if (!ai.claude.ready) return `Beacon will only check existing pages. ${NO_SEARCH}`;
  const open = board.tasks.filter(
    (task) => task.agent === 'growth' && foreign(task) && !task.closed,
  ).length;
  if (open >= limits.waiting) {
    return `Beacon has ${pages(open)} awaiting review. It proposes more when fewer than ${limits.waiting} are open.`;
  }
  const alone = `It proposes up to ${pages(limits.run)}, and fewer when others wait. Helm has Beacon write them without your approval, and begins at most three new pages in one week.`;
  if (research)
    return `Claude Code searches and opens public sources for your approved topic without accessing files. GritShip checks cited passages. ${full ? alone : `You review up to ${pages(limits.run)} before Beacon writes.`}`;
  return `For new pages, GritShip sends product keywords to Google or DuckDuckGo for suggestions. Claude Code searches the web on your Claude plan using the project description, without accessing files. ${full ? `${alone} Search volume is unknown.` : `It proposes up to ${pages(limits.run)}. Search volume is unknown. You approve each page before Beacon writes it.`}`;
}

/** Why a run of Beacon added nothing. */
export function reason(why: Unrun, detail: string | null): string {
  if (why === 'unread') {
    return 'GritShip has not read this project yet. Have it read first: Beacon works from what GritShip understood.';
  }
  if (why === 'full') {
    return detail
      ? `The board is full with ${detail} open tasks. Close some, and Beacon can add more.`
      : 'The board is full. Close some tasks, and Beacon can add more.';
  }
  // A run of Radar fails in the same ways, and its other sentences do not name it.
  return radars(why, detail);
}

/** Why GritShip gave the look for new pages no phrases. The look went on without them. */
const UNTYPED: Partial<Record<Extract<Listed, { ok: false }>['why'], string>> = {
  offline: 'No search engine could be reached.',
  late: 'No search engine answered in time.',
  unreadable: 'What the search engines answered was no list of phrases.',
};

/** What GritShip looked up for a look for new pages. Empty when it looked nothing up. */
function typed(phrases: Listed | undefined): string {
  if (!phrases) return '';
  if (!phrases.ok) {
    const why = UNTYPED[phrases.why] ?? 'GritShip could not look them up, and cannot tell why.';
    return ` GritShip gave it no phrases from the autocomplete of a search engine, so it searched without them. ${why}`;
  }
  if (phrases.got === 0) {
    return ' The autocomplete of the search engine completed nothing for this product, so it searched without phrases.';
  }
  const got = phrases.got === 1 ? 'one phrase' : `${phrases.got} phrases`;
  const more = phrases.more ? `, and left out ${phrases.more} more` : '';
  return ` GritShip gave it ${got} that people type, from the autocomplete of a search engine${more}.`;
}

/** How the last look for new pages ended. */
export function sought(topics: Ran, zone?: string): string {
  const when = moment(topics.at, zone);
  if (!topics.ok) {
    const why = topics.why === 'web' ? NO_SEARCH : reason(topics.why, topics.detail);
    return `The look of Beacon for new pages of ${when} proposed none. ${why}`;
  }
  // The summary is the AI's own sentence, so it is shown as a quote.
  const words = topics.summary ? ` It said: "${topics.summary}"` : '';
  const added = topics.added === 0 ? 'no page' : pages(topics.added);
  return `Claude Code last looked for new pages on ${when}, and proposed ${added}.${words}${typed(topics.phrases)}`;
}

/** What GritShip found on the live site before a run. Empty when it did not look. */
function seen(site: Listed | undefined): string {
  if (!site) return '';
  if (!site.ok) return ' GritShip could not look at the live site, so Beacon worked without that.';
  const count = site.got + site.more;
  if (!count) return ' GritShip found no fault on the live site before that.';
  if (site.more) {
    return ` GritShip found ${count} faults on the live site before that, and gave ${site.got} of them to Beacon.`;
  }
  return ` GritShip found ${count === 1 ? 'one fault' : `${count} faults`} on the live site before that, and gave ${count === 1 ? 'it' : 'them'} to Beacon.`;
}

/** How the last run of Beacon ended. */
export function outcome(last: Ran, zone?: string): string {
  const when = moment(last.at, zone);
  if (!last.ok) {
    return `The run of Beacon of ${when} added no task. ${reason(last.why, last.detail)}`;
  }
  const tool = toolName(last.by);
  // The summary is the AI's own sentence, so it is shown as a quote.
  const words = last.summary ? ` It said: "${last.summary}"` : '';
  return `${tool} did the last run of Beacon, on ${when}, and added ${count(last.added)}.${words}${seen(last.site)}`;
}

/**
 * What the screen says of Beacon, line by line: where Beacon stands, what went wrong when it
 * was asked to run, and then what the two parts of a run would do or why none can begin now.
 */
export function told(now: Now, zone?: string): Line[] {
  const said: Line[] = [];
  if (now.atWork) {
    said.push({
      text: 'Beacon is at work. This can take a few minutes. You can leave this screen, and the run goes on.',
      problem: false,
    });
  } else if (now.last) {
    said.push({ text: outcome(now.last, zone), problem: !now.last.ok });
    if (now.topics) said.push({ text: sought(now.topics, zone), problem: !now.topics.ok });
  } else {
    said.push({ text: 'Beacon has not run for this project yet.', problem: false });
  }
  if (now.fault) said.push({ text: now.fault, problem: true });
  if (!now.atWork) {
    const stop = halt(now);
    said.push({ text: stop ?? pledge(now.project, now.board.room), problem: false });
    // What stops a run stops both of its parts, so the second one is said only of a run that can begin.
    if (!stop) said.push({ text: seeks(now), problem: false });
  }
  return said;
}
