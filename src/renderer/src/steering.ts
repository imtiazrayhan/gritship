// What the screen of one project says about Helm, the agent that leads the others. Words only,
// so they can be tested without a window.
import type { Answered, Entry } from '../../shared/activity';
import type { Task, Worker } from '../../shared/board';
import type { Forge } from '../../shared/forge';
import type { Due, End, Giving, Helm, Pace, Round, Saving, Strain, Undue } from '../../shared/helm';
import type { Release } from '../../shared/release';
import { toolName } from './reading';
import { reason as beacons, type Line } from './beaconing';
import { probed, refusal, WITH_GH } from './forging';
import { called, either, given, reason as owns } from './owning';
import { clock, count, hour, moment, reason, weekly } from './planning';
import { count as drafts, reason as signals } from './signaling';

/** What the screen needs of a task to name it. */
type Titled = Pick<Task, 'id' | 'title'>;

/** A task by its title. One that is not on the board any more has its number only. */
function named(id: number, tasks: readonly Titled[]): string {
  const task = tasks.find((one) => one.id === id);
  return task ? `the task "${task.title}"` : `task ${id}`;
}

/** The agents of GritShip that Helm has run by the clock, each behind a switch of its own. */
export type Timer = 'radar' | 'beacon' | 'signal';
export const NAMES = { radar: 'Radar', beacon: 'Beacon', signal: 'Signal' } as const;
/** The ones beside Radar, which has work in every project and is told of by itself. */
export const TIMERS = ['beacon', 'signal'] as const;

/** The names of these that are switched on, and one word for all that the user made and chose this for. */
export const timed = (helm: Pick<Helm, (typeof TIMERS)[number] | 'agents'>): string[] => [
  ...TIMERS.filter((one) => helm[one].on).map((one) => NAMES[one]),
  ...(helm.agents.length ? ['one of your agents'] : []),
];

/** The agents that Helm has run. Empty when every switch is off. */
const runners = (others: readonly string[], radar: boolean) =>
  either([...(radar ? ['Radar'] : []), ...others]);

/** The full thresholds and fallback are shown before enabling scans. */
const scans = (pace: Pace): string =>
  `Radar scans every 1 to ${pace.stale} hours based on ready work. It slows down after repeated scans find none.`;

/** What follows when a run fails that Helm started. */
const retried = (pace: Pace): string =>
  `When a run that Helm started fails, Helm starts it again after ${pace.retry} minutes. After ${pace.tries} tries the run counts, and the next one is due as usual.`;

/** What Helm does, said under its name. `radar` is true when it has Radar run. */
export function duty(pace: Pace, radar = true): string {
  const runs = radar
    ? scans(pace)
    : 'It does not have Radar run, because the switch for that is off.';
  return `Helm leads the other agents. It reads what you write under a task and the tasks that you add, does on the board what you ask for, and answers under the task. ${runs} ${retried(pace)} Helm changes only the board, and nothing of your product.`;
}

/**
 * Whether Helm works by itself, and what that costs. `gives` is true when it gives Forge tasks,
 * `others` are the agents beside Radar that it has run, `radar` is true when it has Radar run, and
 * `writes` when it gives Beacon content tasks.
 */
export function rhythm(
  on: boolean,
  pace: Pace,
  gives = false,
  others: readonly string[] = [],
  radar = true,
  writes = false,
): string {
  if (!on) return 'Helm is off. It looks at this project only when you have it look.';
  const who = runners(others, radar);
  const due = who && `a run of ${who} is due`;
  const takers = given(gives, writes);
  const when = !due
    ? `a task waits for it${takers ? ` or it gives ${takers} a task` : ''}`
    : takers
      ? `a task waits for it, ${due}, or it gives ${takers} a task`
      : `a task waits for it or ${due}`;
  return `Helm is on. While GritShip runs, also with its window closed, it looks at this project every ${pace.every} minutes. It asks an AI, on your AI plan, only when ${when}.`;
}

/**
 * Said while a round goes on. `others` are the agents beside Radar that Helm has run, and `writes`
 * is true when it gives Beacon content tasks.
 */
export function busy(gives: boolean, others: readonly string[] = [], writes = false): string {
  const each = others.length ? ' for each agent that it has run' : '';
  const takers = given(gives, writes);
  const long = takers ? `, and much longer when it gives ${takers} a task` : '';
  return `Helm is at work. This can take a few minutes${each}${long}. You can leave this screen, and it goes on.`;
}

/**
 * What the switch does with which Helm has Radar, Beacon or Signal run, in paragraphs. It is said before
 * the user turns the switch on: after that, a run begins without a press of a button. `gives` is
 * true when Helm gives Forge tasks, and `writes` when it gives Beacon content tasks. That one is
 * not there for a project without a repo, which has no such tasks.
 */
export function routine(
  which: Timer,
  on: boolean,
  pace: Pace,
  gives = false,
  writes?: boolean,
  scheduledSender = false,
): string[] {
  const has = on
    ? 'While Helm is on, it has'
    : 'With this switch on, and while Helm is on, Helm has';
  const rule = (name: string, age: string, only = '') =>
    `${has} ${name} run when its last run is ${age} old, and when it never ran.${only} ${retried(pace)}`;
  // Signal files no task, so only the two others have something for Forge and Beacon.
  const takers = given(gives, writes === true);
  const files = (name: string) => [
    ...(takers
      ? [
          `Helm gives ${takers} tasks too, so ${takers} can begin on a task of ${name} before you read it.`,
        ]
      : []),
    'Each run works on your AI plan and can take a few minutes.',
  ];
  if (which === 'radar') {
    return [
      `${has} Radar run at its first opportunity. With automatic code or content work on, Radar waits 1 hour for an empty queue, 3 hours for 1–2 ready tasks, ${pace.quiet} hours for 3–${pace.few} and ${pace.stale} hours for more. Scans that find no ready work slow the pace. Otherwise it waits ${pace.stale} hours, or ${pace.quiet} hours with fewer than ${pace.few} open tasks. ${retried(pace)}`,
      'Radar rotates through product, engineering, growth, conversion, retention and maintenance. It can group related tasks into an initiative with a shared goal. A scan only changes the board.',
      ...files('Radar'),
    ];
  }
  if (which === 'beacon') {
    return [
      rule('Beacon', `${pace.beacon} days`),
      'Beacon then works as it does after a press on its button. An AI looks at the pages that the product has now, and Beacon adds search improvements to the list of tasks. After that it looks for pages that the product lacks: GritShip asks the autocomplete of Google, or of DuckDuckGo, what people type, and Claude Code searches the web, on your Claude plan. Each page that it proposes waits for you. A run changes nothing of the product.',
      ...(writes === undefined
        ? []
        : [
            `Whether Helm also gives Beacon content tasks to work on, the switch "${WRITES}" says. It is here while this one is on.`,
          ]),
      ...files('Beacon'),
    ];
  }
  if (scheduledSender) {
    return [
      rule('Signal', `${pace.signal} hours`),
      'Claude Code searches the web for potential contacts and writes a draft for each. Signal confirms the address and quotation on public pages before Helm can send a new draft through the selected account.',
      'Drafts without confirmation wait for your review. Helm never sends older drafts or drafts you edited.',
      'Each run works on your Claude plan and can take a few minutes.',
    ];
  }
  return [
    rule(
      'Signal',
      `${pace.signal} hours`,
      ` It does so only while fewer than ${pace.drafts} drafts wait for you.`,
    ),
    'Signal then works as it does after a press on its button. Claude Code searches the whole web and reads pages of any site, and Signal adds a draft for each person who is worth one email. With this switch on, such a search begins without you.',
    'No email is sent by this. You still read each draft, and you send each one yourself.',
    'Each run works on your Claude plan and can take a few minutes.',
  ];
}

const quoted = (detail: string | null) => (detail ? `: "${detail}"` : '');

/** Why no run of an agent is due, and what the user can do about it. */
const undue = (why: Undue, detail: string | undefined, name: string, pace: Pace): string =>
  ({
    full: 'the board is full. Close some tasks first.',
    drafts: `${pace.drafts} drafts or more wait for you. Send or dismiss some first.`,
    unreadable: 'the file signal.json of this project cannot be read. Correct the file first.',
    stopped: `its last ${pace.tries} runs failed with the same fault${quoted(detail ?? null)}. Correct that, then run ${name} yourself. When that goes well, Helm starts it again.`,
  })[why];

/** Said while Helm gives Forge or Beacon no task, because its work failed again and again. */
const halts = (name: string, fault: string, pace: Pace): string =>
  `Helm gives ${name} no task now, because its work failed ${pace.tries} times in a row with the same fault${quoted(fault)}. Correct that, then have ${name} work on a task. When that goes well, Helm goes on.`;

const PLANS = { claude: 'Claude', agy: 'Gemini', codex: 'Codex' } as const;

/** How much is used of the plans of which Helm leaves the rest to the user. */
const spent = ({ plans }: Saving): string =>
  plans
    .map(({ tool, used }, index) => {
      if (!index) return PLANS[tool] + "'s weekly limit is " + used + '% used';
      const join = index === plans.length - 1 ? ', and ' : ', ';
      return join + PLANS[tool] + "'s " + used + '%';
    })
    .join('');

/** What Helm does not do because of that, and until when: `what` is "starts no run of Radar". */
const saving = (what: string, saves: Saving, zone?: string): string =>
  `${spent(saves)}. Helm ${what} ${saves.until ? `before ${weekly(saves.until, zone)}` : 'now'}.`;

/** The limit that holds back the next task of an agent. Null when none is there to hold back. */
export const held = ({ next, stopped, saves }: Giving): Saving | null =>
  (next !== null && !stopped && saves) || null;

/**
 * When Helm has an agent run next, or why it does not. `name` is the agent and `next` says when
 * its next run is due. `atWork` is true while that agent runs, also when the user started it.
 * `stop` says why no run of it could begin now, when the screen knows a reason that Helm does not.
 * `zone` is the time zone: the Mac's own without it.
 */
export function coming(
  name: string,
  next: Due,
  helm: Pick<Helm, 'on' | 'busy' | 'pace' | 'rests'>,
  { atWork, stop }: { atWork: boolean; stop: string | null },
  now = new Date(),
  zone?: string,
): string {
  if (atWork) return `${name} is at work now.`;
  if (!helm.on) return `Helm is off, so it starts no run of ${name} now.`;
  if (stop) return `Helm can start no run of ${name} now. ${stop}`;
  if (!next.ok) {
    return `Helm starts no run of ${name} now, because ${undue(next.why, next.detail, name, helm.pace)}`;
  }
  if (next.saves) return saving(`starts no run of ${name}`, next.saves, zone);
  const soon = helm.rests
    ? 'after the quiet hours'
    : helm.busy
      ? 'in this round or in the next one'
      : 'at its next look';
  if (!next.at) {
    return `${name} has not run for this project yet. Helm starts its first run ${soon}.`;
  }
  return Date.parse(next.at) <= now.getTime()
    ? `A run of ${name} is due now. Helm starts it ${soon}.`
    : `The next run of ${name} is due on ${moment(next.at, zone)}. Helm starts it at its first look after that.`;
}

/** The same for Radar, Beacon or Signal. */
export function upcoming(
  which: Timer,
  helm: Pick<Helm, 'on' | 'busy' | 'pace' | 'rests' | 'passed' | Timer>,
  state: { atWork: boolean; stop: string | null },
  now?: Date,
  zone?: string,
): string {
  const said = coming(NAMES[which], helm[which].next, helm, state, now, zone);
  if (which === 'radar' && helm.on && helm.passed) {
    return `Helm left out a run of Radar on ${moment(helm.passed, zone)}, because nothing that Radar reads had changed. ${said}`;
  }
  return said;
}

const AGENT: Record<Worker, string> = { forge: 'Forge', beacon: 'Beacon' };

/**
 * What the switch does with which Helm gives Forge tasks, or Beacon content tasks, in paragraphs.
 * It is said before the user turns the switch on: after that, files of the repo are changed and
 * pushed without a press of a button.
 */
export function errand(on: boolean, pace: Pace, worker: Worker = 'forge'): string[] {
  const name = AGENT[worker];
  const who = on
    ? `While Helm is on, it gives ${name}`
    : `With this switch on, and while Helm is on, Helm gives ${name}`;
  const [kind, does] =
    worker === 'beacon'
      ? ['content task', 'write or edit the content']
      : ['task', 'change the code'];
  return [
    `${who} one task per round. It picks the most important open ${kind} ${name} can do alone. Once ${name} works on a task, only you can ask it to work on it again. If no AI can do the work, Helm waits ${pace.retry} minutes before trying again. Tasks it has yet to try come first. When a tool reports that 85% or more of its weekly limit is used, Helm pauses new automatic work on that plan.`,
    `${name} then works as it does after a press on its button. It fetches the newest state of the repo and has an AI ${does}, in a folder and on a branch of its own. GritShip runs the checks of the project on a copy of the change. When a check fails, the AI corrects its change, and stops after two corrections in a row that bring the checks no further, or after five in all. A second AI model then reads the change, and what it finds goes back to the first one once. The second one then reads the corrected change. When no check failed because of the change, the second reading left nothing to correct and nothing in the change holds it back, such as a changed script of package.json, GritShip commits the change with the name that git has for you and pushes its branch to GitHub. No person reads it before that. When such a change is not released, GritShip also makes the pull request, ${WITH_GH}. Any other change waits for you on its task.`,
    `All of this is on your AI plan. A round goes on until ${name} is done, and what you write meanwhile waits for the next round.`,
  ];
}

/**
 * How far a change can go that Helm has Forge or Beacon make. `live` is the live page of the project when
 * the release is switched on for it, or null, and `script` the script that tests the live site then.
 */
export function caution(live: string | null, script?: string): Line {
  if (live === '') return { text: further({ on: true, url: null }), problem: true };
  return live
    ? {
        text: `Auto-deploy is on. Require pull requests sends changes through the PR queue. Otherwise a change can go live without your approval when every check passes and nothing needs your review. For direct releases, GritShip then looks at ${live} for 10 minutes, and undoes the release when the page stops answering.${probed(script)}`,
        problem: true,
      }
    : {
        text: 'Auto-deploy is off. Nothing reaches the main branch automatically. You can merge in Assisted mode or on GitHub.',
        problem: false,
      };
}

/** What goes on while Forge works. */
const STEPS: Record<NonNullable<Forge['step']>, string> = {
  sources: 'an AI looks for sources on the web',
  code: 'an AI changes the code',
  checks: 'the checks of the project run on the change',
  fix: 'an AI corrects the change',
  read: 'a second AI model reads the change',
  push: 'GritShip pushes the branch of the change to GitHub',
  release: 'GritShip releases the change and looks at the live page',
  trial: 'your script tests the live site after the release',
  open: 'GritShip makes the pull request on GitHub',
  pictures: 'GritShip takes the pictures of the website before and after the change',
};

/** The same for the agent that does it: Beacon writes content where Forge changes code. */
const stepOf = (step: NonNullable<Forge['step']>, worker: Worker): string =>
  step === 'code' && worker === 'beacon' ? 'an AI writes the content' : STEPS[step];

/** What Helm says of the tasks that it gives an agent. */
const giver = (helm: Pick<Helm, 'forge' | 'content'>, worker: Worker): Giving | undefined =>
  worker === 'beacon' ? helm.content : helm.forge;

/** How often Helm gave Forge a task. It can be the same task more than once, so no tasks are counted. */
const often = (times: number) =>
  times === 0 ? 'no task' : times === 1 ? 'a task once' : `a task ${times} times`;

/**
 * What comes next while Helm gives Forge tasks, or Beacon content tasks. `smith` is what that agent
 * does now, and `zone` the time zone of the clock: the Mac's own without it.
 */
export function ahead(
  { on, pace, rests, ...helm }: Pick<Helm, 'on' | 'forge' | 'content' | 'pace' | 'rests'>,
  smith: Forge,
  tasks: readonly Titled[],
  zone?: string,
  worker: Worker = 'forge',
): string {
  const name = AGENT[worker];
  if (smith.task !== null) {
    const step = smith.step ? `: ${stepOf(smith.step, worker)}` : '';
    return `${name} works on ${named(smith.task, tasks)} now${step}. Helm gives it no other task before that is done.`;
  }
  if (!on) return `Helm is off, so it gives ${name} no task now.`;
  const giving = giver(helm, worker);
  if (giving?.stopped) return halts(name, giving.stopped, pace);
  const saves = giving && held(giving);
  if (saves) return saving(`gives ${name} no task`, saves, zone);
  if (!giving || giving.next === null) {
    const kind = worker === 'beacon' ? 'content task' : 'task';
    return `No open ${kind} fits now. Helm gives ${name} only a ${kind} that ${name} could do alone and has not worked on yet, and that waits neither for Helm nor for you.`;
  }
  const next = named(giving.next, tasks);
  const said = rests
    ? `After the quiet hours, Helm gives ${name} ${next}.`
    : giving.again
      ? `At the last try, ${name} did no work, so Helm waits. It gives ${name} ${next} by itself after ${clock(giving.again, zone)}, and at once when you have it look now.`
      : `Next, Helm gives ${name} ${next}.`;
  return `${said} It gave ${name} ${often(giving.today)} so far today.`;
}

/** How many tasks wait for Helm. */
export function queue(waits: number, pace: Pace): string {
  if (waits === 0) return 'No task waits for Helm.';
  if (waits === 1) return 'One task waits for Helm.';
  const all = `${waits} tasks wait for Helm.`;
  return waits > pace.once ? `${all} It deals with ${pace.once} of them in a round.` : all;
}

/** How the work of Forge ended that Helm started. What it changed, and why it failed, is on the task. */
const ENDS: Record<End, string> = {
  waits: 'Forge changed the code. The change is not on GitHub, and waits for you on the task.',
  pushed:
    'Forge changed the code, and the branch of the change is on GitHub. The task says whether it has a pull request.',
  unreleased:
    'Forge changed the code, and the branch of the change is on GitHub. It was not released. The task says why, and whether it has a pull request.',
  released: 'Forge changed the code, and the change was released to the main branch.',
  broke:
    'Forge changed the code, and the change was released. Then the live page stopped answering. The task says what followed.',
  failing:
    'Forge changed the code, and the change was released. Then your script failed against the live site. The task says what followed.',
  blocked: 'Forge left the code as it is. Its reason is on the task.',
  empty: 'Forge changed no file of the repo.',
  unsafe: 'GritShip removed the change, because it was not safe. The task says why.',
  later: 'No AI could do the work then, and the task says why. Helm gives Forge this task again.',
  failed: 'Forge could not finish its work. The task says why.',
};

/** How the work of Beacon on a content task ended that Helm started. */
const BEACON_ENDS: Record<End, string> = {
  waits: 'Beacon changed the content. The change is not on GitHub, and waits for you on the task.',
  pushed:
    'Beacon changed the content, and the branch of the change is on GitHub. The task says whether it has a pull request.',
  unreleased:
    'Beacon changed the content, and the branch of the change is on GitHub. It was not released. The task says why, and whether it has a pull request.',
  released: 'Beacon changed the content, and the change was released to the main branch.',
  broke:
    'Beacon changed the content, and the change was released. Then the live page stopped answering. The task says what followed.',
  failing:
    'Beacon changed the content, and the change was released. Then your script failed against the live site. The task says what followed.',
  blocked: 'Beacon left the files as they are. Its reason is on the task.',
  empty: 'Beacon changed no file of the repo.',
  unsafe: 'GritShip removed the change, because it was not safe. The task says why.',
  later: 'No AI could do the work then, and the task says why. Helm gives Beacon this task again.',
  failed: 'Beacon could not finish its work. The task says why.',
};

/** What Helm did in one round. `tasks` are the ones on the board, which it is told of by number. */
export function told(
  { heard, radar, beacon, signal, agents, forge, content }: Round,
  tasks: readonly Titled[] = [],
): string {
  const said: string[] = [];
  if (heard?.ok) {
    const split = heard.added ? ` and added ${count(heard.added)} by a split` : '';
    const tool = toolName(heard.by, 'Gemini, through agy');
    said.push(`Helm answered under ${count(heard.settled)}${split}, with ${tool}.`);
  } else if (heard) {
    said.push(
      heard.why === 'later'
        ? `No AI could do the work of Helm now${quoted(heard.detail)}. The tasks wait on.`
        : `Helm could not deal with what you wrote${quoted(heard.detail)}. The tasks wait on.`,
    );
  }
  if (radar) {
    said.push(`${heard ? 'It' : 'Helm'} had Radar run.`);
    said.push(
      radar.ok
        ? `Radar added ${count(radar.added)}.`
        : `The run added no task. ${reason(radar.why, radar.detail)}`,
    );
  }
  // From here on Helm is named again: after a run of another agent, "it" would be that agent.
  if (beacon) {
    said.push(
      beacon.ok
        ? `Helm had Beacon run. Beacon added ${count(beacon.added)}.`
        : `Helm had Beacon run. The run added no task. ${beacons(beacon.why, beacon.detail)}`,
    );
  }
  if (signal) {
    said.push(
      signal.ok
        ? `Helm had Signal run. Signal added ${drafts(signal.added)}.`
        : `Helm had Signal run. The run added no draft. ${signals(signal.why, signal.detail)}`,
    );
  }
  for (const { name, ran } of agents) {
    said.push(`Helm had ${called(name)} run.`);
    said.push(
      ran.ok
        ? `The run added ${count(ran.added)}.`
        : `The run added no task. ${owns(ran.why, ran.detail)}`,
    );
  }
  if (forge) {
    const task = named(forge.task, tasks);
    said.push(
      forge.ok
        ? `Helm gave Forge ${task}. ${ENDS[forge.end]}`
        : `Helm wanted to give Forge ${task}, and Forge did not begin. ${refusal(forge.why, forge.detail)}`,
    );
  }
  if (content) {
    const task = named(content.task, tasks);
    said.push(
      content.ok
        ? `Helm gave Beacon ${task}. ${BEACON_ENDS[content.end]}`
        : `Helm wanted to give Beacon ${task}, and Beacon did not begin. ${refusal(content.why, content.detail, 'beacon')}`,
    );
  }
  return said.join(' ');
}

/** True for a round in which something failed or left nothing. */
export function wrong({ heard, radar, beacon, signal, agents, forge, content }: Round): boolean {
  const runs = [heard, radar, beacon, signal, ...agents.map((one) => one.ran)];
  if (runs.some((one) => one?.ok === false)) return true;
  if (forge && (!forge.ok || !['waits', 'pushed', 'released'].includes(forge.end))) return true;
  if (content && (!content.ok || !['waits', 'pushed', 'released'].includes(content.end))) {
    return true;
  }
  return false;
}

/**
 * Said after a look that the user asked for, and in which Helm did nothing. `gives` is true when
 * Helm gives Forge tasks, `others` are the agents beside Radar that it has run, `radar` is true
 * when it has Radar run, and `writes` when it gives Beacon content tasks.
 */
export function idle(
  waits: number,
  gives = false,
  others: readonly string[] = [],
  radar = true,
  writes = false,
): string {
  if (waits > 0) return 'Helm looked and answered nothing this time. The tasks wait on.';
  const who = runners(others, radar);
  const did = [
    ...(who ? [`it started no run of ${who}`] : []),
    ...(gives || writes ? [`it gave ${given(gives, writes)} no task`] : []),
  ];
  const last = did.pop();
  const rest = last ? `${did.map((one) => `, ${one}`).join('')}, and ${last}` : '';
  return `Helm looked. No task waits for it${rest}.`;
}

/** Said where a comment is written: who reads it, and when. */
export function hint(on: boolean, worker: Worker = 'forge'): string {
  const reads = on
    ? 'Helm reads your comment in its next round, does on the board what it asks for, and answers here.'
    : 'Helm is off for this project. It reads your comment when you switch it on or have it look.';
  return `${reads} ${worker === 'beacon' ? 'Beacon' : 'Forge'} reads it when it works on the task.`;
}

/**
 * What a task waits for: a look of Helm, or the user's answer to a question of Helm. Null when
 * it waits for neither. `waits` are the numbers of the tasks that Helm says wait for it.
 */
export function wait(
  task: Pick<Task, 'id' | 'notes'>,
  waits: readonly number[],
): 'helm' | 'you' | null {
  if (waits.includes(task.id)) return 'helm';
  // Only words of Helm have the mark: the app drops it from any other when it reads the board.
  return task.notes?.findLast((note) => note.by !== 'forge' && note.by !== 'beacon')?.asks
    ? 'you'
    : null;
}

// ---- The short words of the screens: under a switch, beside a number and in a row.

/** Said where Helm would go on, while a weekly limit holds it back. The switches say until when. */
export const LIMIT = 'Helm waits for the weekly limit';

/**
 * What a weekly limit holds back while the rest of the work of Helm goes on, or null. When it holds
 * back all of it, that stands beside the next look. `gives` is true when Helm gives Forge tasks.
 */
export function partly(
  helm: Pick<Helm, 'saves' | 'forge' | 'content' | 'agents' | Timer>,
  gives: boolean,
  zone?: string,
): string | null {
  if (helm.saves) return null;
  const run = (next: Due) => (next.ok && next.saves) || null;
  const tasks = [
    { name: 'Forge', saves: gives ? held(helm.forge) : null },
    { name: 'Beacon', saves: helm.content?.on ? held(helm.content) : null },
  ].filter((one) => one.saves);
  const starts = [
    ...(['radar', ...TIMERS] as const).map((one) => ({
      name: NAMES[one] as string,
      saves: helm[one].on ? run(helm[one].next) : null,
    })),
    {
      name: 'one of your agents',
      saves: helm.agents.map(({ next }) => run(next)).find(Boolean) ?? null,
    },
  ].filter((one) => one.saves);
  // The plan of one tool is held back and the other one is not, so it is the same limit each time.
  const saves = [...tasks, ...starts][0]?.saves;
  if (!saves) return null;
  const names = (all: typeof tasks) => all.map((one) => one.name);
  const what = [
    ...(tasks.length ? [`gives ${names(tasks).join(' and ')} no task`] : []),
    ...(starts.length ? [`starts no run of ${either(names(starts))}`] : []),
  ];
  return saving(what.join(' and '), saves, zone);
}

/** What Helm does while its own switch is on. */
export const habit = (pace: Pace): string =>
  `Helm looks at the project every ${pace.every} minutes while GritShip runs.`;

/** The title of the switch for Forge. */
export const TAKES = 'Take tasks from Helm';

/** The title of the switch for the content tasks of Beacon. */
export const WRITES = 'Take content tasks from Helm';

/** What Helm does while the switch for Forge is on, or the one for the content tasks of Beacon. */
export const share = (worker: Worker = 'forge'): string =>
  `Each round, Helm picks the most important ${worker === 'beacon' ? 'content task' : 'task'} ${AGENT[worker]} can do alone.`;

/** What Forge does with a change while the release switch is on. */
export const further = ({ on, url }: Release): string =>
  on && !url
    ? 'Eligible changes can reach the main branch automatically without a live check or rollback.'
    : on || url
      ? 'Eligible changes can reach the main branch automatically. Require pull requests prevents direct releases.'
      : 'Eligible changes can reach the main branch automatically. Require pull requests prevents direct releases. To switch it on, name the live page first.';

/** What Helm does while the switch for Radar, Beacon or Signal is on: a title, and a line under it. */
export function cadence(
  which: Timer,
  pace: Pace,
  scheduledSender = false,
): { title: string; words: string } {
  if (which === 'radar') {
    return {
      title: 'Find work automatically',
      words: scans(pace),
    };
  }
  if (which === 'beacon') {
    return {
      title: `Run every ${pace.beacon === 7 ? 'week' : `${pace.beacon} days`}`,
      words: `Helm starts Beacon when its last run is ${pace.beacon} days old.`,
    };
  }
  return {
    title: `Run every ${pace.signal === 24 ? 'day' : `${pace.signal} hours`}`,
    words: scheduledSender
      ? 'Helm can send new drafts after Signal checks the address and quotation.'
      : `Helm starts Signal when its last run is ${pace.signal} hours old and fewer than ${pace.drafts} drafts wait.`,
  };
}

/** False while the switch for an agent can do nothing. `upcoming` says why, and that must be seen. */
export const runs = (
  which: Timer,
  helm: Pick<Helm, 'on' | Timer>,
  { atWork, stop }: { atWork: boolean; stop: string | null },
): boolean =>
  atWork || (helm.on && stop === null && helm[which].next.ok && !helm[which].next.saves);

/**
 * False while the switch for Forge, or the one for the content tasks of Beacon, can do nothing.
 * `ahead` says why, and that must be seen.
 */
export function gets(
  { on, ...helm }: Pick<Helm, 'on' | 'forge' | 'content'>,
  smith: Forge,
  worker: Worker = 'forge',
): boolean {
  const giving = giver(helm, worker);
  return (
    smith.task !== null ||
    (on &&
      giving !== undefined &&
      !giving.stopped &&
      !held(giving) &&
      giving.next !== null &&
      giving.again === null)
  );
}

/** Said in short where Helm starts an agent no more, because it failed again and again. */
export const failedFor = (pace: Pace): string => `Helm stopped after ${pace.tries} failures`;

/** The next task for Forge or why it waits. */
export function spare(
  { on, forge, pace }: Pick<Helm, 'on' | 'forge' | 'pace'>,
  gives: boolean,
): string {
  if (!gives) return 'Helm gives Forge no task';
  if (!on) return 'Helm is off';
  if (forge.stopped) return failedFor(pace);
  if (held(forge)) return LIMIT;
  if (forge.next === null) return 'No open task fits now';
  if (forge.again) return 'Helm waits after a try that failed';
  return `Task ${forge.next} is next`;
}

/** What Helm waits for while the Mac holds its look back. */
export const UNTIL: Record<Strain, string> = {
  heat: 'until the Mac is cooler',
  battery: 'until the Mac is plugged in',
  memory: 'until the Mac has free memory',
};

/** Until when Helm rests, or null when these are no quiet hours. */
export const resting = ({ quiet, rests }: Pick<Helm, 'quiet' | 'rests'>): string | null =>
  quiet && rests ? hour(quiet.to) : null;

/** How often Helm looks, or what it waits for. It stands beside when the next look is. */
export function paced({
  looks,
  pace,
  strain,
  saves,
  ...hours
}: Pick<Helm, 'looks' | 'pace' | 'strain' | 'quiet' | 'rests' | 'saves'>): string {
  // It lasts for days, and quiet hours for a night.
  if (saves) return spent(saves);
  if (resting(hours)) return 'Quiet hours';
  if (strain) return `Helm waits ${UNTIL[strain]}`;
  return looks ? `Every ${pace.every} minutes` : 'Only when you have it look';
}

/** The tasks that wait for Helm, by their numbers. */
export function asked(waits: readonly number[], pace: Pace): string {
  if (waits.length === 0) return 'No task waits for Helm';
  if (waits.length > pace.once) return `Helm deals with ${pace.once} in a round`;
  const all = [...waits].sort((a, b) => a - b);
  if (all.length === 1) return `On task ${all[0]}`;
  return `On tasks ${all.slice(0, -1).join(', ')} and ${all.at(-1)}`;
}

/** What goes on for the task that Forge or Beacon works on. */
export function goes(step: Forge['step'], worker: Worker = 'forge'): string {
  const text = step ? stepOf(step, worker) : `${AGENT[worker]} is at rest`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Said where the rounds stand while there is none. */
export const NO_ROUND = 'Helm has done nothing in this project yet.';

/**
 * What Helm answered in a round, or null when the log does not have all of it any more. A round
 * keeps the number of its answers only. They are the newest ones when it ended.
 */
export function answers({ at, heard }: Round, log: readonly Entry[] | null): Answered[] | null {
  const settled = heard?.ok ? heard.settled : 0;
  const all = (log ?? [])
    .filter((one): one is Answered => one.did === 'answered' && one.at <= at)
    .slice(0, settled);
  return all.length === settled ? all : null;
}

/** The tasks of a round that a row of it can open: the ones answered under, and the ones given to Forge or Beacon. */
export function touched(round: Round, log: readonly Entry[] | null): number[] {
  const under = (answers(round, log) ?? []).map(({ task }) => task);
  const ids = [
    ...under,
    ...(round.forge ? [round.forge.task] : []),
    ...(round.content ? [round.content.task] : []),
  ];
  return [...new Set(ids)].sort((a, b) => a - b);
}
