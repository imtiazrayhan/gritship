// What the screen of one project says about Forge, the agent that changes code. Words only, so
// they can be tested without a window.
import { confirmed } from '../../shared/deployment';
import type { AiState } from '../../shared/ai';
import type { Checks, Filed, Forged, Reading, Task, Unread, Worker } from '../../shared/board';
import type { Patch, Unstarted } from '../../shared/forge';
import type { Project } from '../../shared/project';
import type { Release, Unturned } from '../../shared/release';
import { checkGap } from './counting';
import { moment, needsApproval } from './planning';
import { toolName, trouble } from './reading';

const label = (worker: Worker) => (worker === 'beacon' ? 'Beacon' : 'Forge');

/** True for a task that Forge or Beacon can be asked to do. */
export function able(
  task: Pick<Task, 'auto' | 'closed' | 'outside'>,
  project: Pick<Project, 'repo'>,
): boolean {
  return (task.outside?.able ?? task.auto) && !task.closed && project.repo !== null;
}

/** What the button of Forge or Beacon says. `at` is the number of the task that agent works on, or null. */
export function offer(
  task: Pick<Task, 'id' | 'forged' | 'outside' | 'approval'>,
  at: number | null,
  worker: Worker = 'forge',
): string {
  const who = label(worker);
  if (at === task.id) return `${who} is at work…`;
  if (task.forged?.ok) return `Re-run ${who}`;
  return needsApproval(task) ? `Approve and run ${who}` : `Run ${who} on this`;
}

/** The minutes of work on a task after which GritShip begins no further correction. */
const LASTS = 90;

/** What GritShip makes a pull request with. */
export const WITH_GH =
  'with gh, the command-line tool of GitHub, and with the sign-in that gh has on this Mac';

/** What the script of the owner adds to the words about a release. Nothing without one. */
export const probed = (script: string | undefined): string =>
  script
    ? ` After that, your script ${script} tests the live site, and GritShip undoes the release when the script fails.`
    : '';

/**
 * What Forge does, said before the user starts it. `again` is true when the task has a change.
 * `live` is the live page of the project when the release is switched on for it, and `script` the
 * script that tests the live site then.
 */
export function pledge(
  again: boolean,
  live: string | null = null,
  script?: string,
  worker: Worker = 'forge',
): string {
  const main =
    live === ''
      ? 'Automatic releases to main are on without a live page check or automatic rollback.'
      : live
        ? `The release is switched on. When Require pull requests is on, Sentinel’s merge settings apply. Otherwise GritShip can release a change directly if checks pass and nothing requires your review, such as a new package. GritShip then looks at ${live} for 10 minutes, and undoes the release when the page stops answering.${probed(script)} When it does not release such a change, it makes a pull request for it, ${WITH_GH}.`
        : `For a branch that it pushed by itself, GritShip also makes the pull request, ${WITH_GH}. Nothing reaches the main branch automatically. Use Assisted mode in Pull requests or merge the pull request on GitHub.`;
  const opening =
    worker === 'beacon'
      ? 'Beacon fetches the newest state of the repo and has an AI write or edit the content for this task, in a folder and on a branch of its own.'
      : 'Forge fetches the newest state of the repo and has an AI change the code for this task, in a folder and on a branch of its own.';
  const what = `${opening} The AI reads the task and what is written under it, and runs no command. GritShip then runs the checks of the project on a copy of the change: it downloads the packages that the lockfile names, and runs the scripts lint, typecheck, test and build of package.json, shut in so that they read no file of yours and reach no other computer. When a check fails, the AI gets what the check printed and corrects its change, and stops after two corrections in a row that bring the checks no further, or after five in all. A second AI model then reads the change, and what it finds goes back to the first one once. When no check failed because of the change, the second reading left nothing to correct and nothing in the change holds it back, such as a changed script of package.json, GritShip commits the change with the name that git has for you and pushes the branch of the task to GitHub. Any other change it commits and pushes only when you press the button for it. ${main} The work is on your AI plan and can take a few minutes.`;
  return again ? `${what} The change that is there now is replaced.` : what;
}

/** Why Forge or Beacon did not begin. */
export function refusal(why: Unstarted, detail: string | null, worker: Worker = 'forge'): string {
  const who = label(worker);
  switch (why) {
    case 'unknown':
    case 'ai':
    case 'fetch':
    case 'failed':
      // A reading fails in the same ways, and says so in the same words.
      return trouble(why, detail);
    case 'space':
      return 'Less than 2 GB is free on this Mac. Free some space, then try again.';
    case 'gone':
      return 'This task is not on the board any more.';
    case 'repo':
      return worker === 'beacon'
        ? 'This project has no repo, so there are no files that Beacon could edit.'
        : 'This project has no repo, so there is no code that Forge could change.';
    case 'closed':
      return `This task is closed. Open it again, and ${who} can work on it.`;
    case 'owner':
      return `This task is not marked as one that ${who} could do alone.`;
    case 'kind':
      return worker === 'beacon'
        ? 'This is a code task. Forge handles code tasks, not Beacon.'
        : 'This is a content task. Beacon handles content tasks, not Forge.';
    case 'busy':
      return `${who} works on ${detail ? `task ${detail}` : 'another task'} of this project now. It does one task at a time.`;
  }
}

/** Why Forge or Beacon cannot begin now, or null when it can. `reading` is true while GritShip reads the project. */
export function stopped(
  ai: Pick<AiState, 'models'>,
  reading: boolean,
  worker: Worker = 'forge',
): string | null {
  if (!ai.models) return trouble('ai', null);
  // A reading replaces what the agents work from, so Forge and Beacon wait for it like Radar.
  return reading ? `${label(worker)} waits while GritShip reads the project.` : null;
}

/** What is said in place of a change while there is none, named after the task's agent. */
export const unmade = (worker: Worker): string => `This task has no change of ${label(worker)}.`;

const quoted = (detail: string | null) => (detail ? `: "${detail}"` : '');

/** How the work of Forge or Beacon on a task ended. `zone` is the time zone of the date: the Mac's own without it. */
export function outcome(did: Forged, zone?: string): string {
  const when = moment(did.at, zone);
  const who = label(did.worker ?? 'forge');
  if (did.ok) {
    const all = did.files.length + did.more;
    const tool = toolName(did.by, 'Gemini, through agy');
    const made = `${who} changed ${all === 1 ? 'one file' : `${all} files`} on ${when}, with ${tool}.`;
    // The folder went when the task was closed. GitHub holds the branch.
    const where = did.cleared
      ? `${made} The change is on the branch ${did.branch} on GitHub. Its folder on this Mac was removed when the task was closed.`
      : `${made} The change is on the branch ${did.branch}, in the folder ${did.folder}.`;
    // What follows a push that worked is said with the push.
    if (did.pushed?.ok) return where;
    return did.pushed?.commit
      ? `${where} It is committed there, and not pushed.`
      : `${where} It is not committed and not pushed.`;
  }
  switch (did.why) {
    case 'blocked':
      return did.worker === 'beacon'
        ? `Beacon left the files as they are, on ${when}. Its reason is under this task.`
        : `Forge left the code as it is, on ${when}. Its reason is under this task.`;
    case 'empty':
      return `${who} worked on this task on ${when}, and no file of the repo was changed.`;
    case 'unsafe':
      return `${who} worked on this task on ${when}. Its AI left "${did.detail ?? '.git'}" in the folder, which can make git run a program. GritShip removed the change.`;
    case 'later':
      return `No AI could do the work of ${who} on ${when}${quoted(did.detail)}. Try again later.`;
    case 'failed':
      return `${who} could not finish its work on ${when}${quoted(did.detail)}. Try again.`;
  }
}

/** How the checks of the project ended on a change. Without checks, they did not run on it. */
export function verdict(checks: Checks | undefined, zone?: string): string {
  if (!checks) return 'The checks of the project were not run on this change.';
  const when = moment(checks.at, zone);
  if (checks.ran) {
    const failed = checks.steps.find((step) => !step.ok && !step.alone);
    const alone = checks.steps.filter((step) => step.alone).map((step) => `"${step.name}"`);
    // Such a check says nothing about the change. The task that GritShip filed for it says more.
    const apart = !alone.length
      ? ''
      : alone.length === 1
        ? ` The check ${alone[0]} fails on the repo without this change too, so it says nothing about this change.`
        : ` The checks ${alone.join(', ')} fail on the repo without this change too, so they say nothing about this change.`;
    if (failed) {
      const rest = checks.left.length ? ' What comes after it was not run.' : '';
      return `The check "${failed.name}" of the project failed on ${when}.${rest}${apart}`;
    }
    const gap = checkGap(checks);
    if (gap === 'Workflow failed') return 'The browser workflow failed.' + apart;
    if (gap === 'No tests ran') return 'No tests ran in at least one check.' + apart;
    if (gap) return 'The project checks are incomplete.' + apart;
    const passed = checks.steps.length - alone.length;
    if (alone.length) {
      const others =
        passed === 0
          ? 'No other check ran'
          : passed === 1
            ? 'The other check passed'
            : `The other ${passed} checks passed`;
      return `${apart.trim()} ${others} on ${when}.`;
    }
    return checks.steps.length === 1
      ? `The check of the project passed on ${when}.`
      : `All ${checks.steps.length} checks of the project passed on ${when}.`;
  }
  switch (checks.why) {
    case 'none':
      return 'GritShip found no check to run. It runs the scripts lint, typecheck, test and build of a package.json, and this repo has none of them.';
    case 'manager':
      // Only a board that an earlier version of GritShip wrote names a tool here.
      return checks.detail
        ? `GritShip did not run the checks on ${when}. It could not install packages with ${checks.detail} then, and now it can. Run the checks again.`
        : 'GritShip did not run the checks. The repo has no lockfile of npm, pnpm, yarn or bun, and GritShip installs only what such a file names.';
    case 'tools':
      return checks.detail
        ? `GritShip did not run the checks. This project installs its packages with ${checks.detail}, and GritShip found no ${checks.detail} on this Mac.`
        : 'GritShip did not run the checks. It found no node and npm on this Mac.';
    case 'install':
      return `GritShip did not run the checks on ${when}. The packages of the project could not be installed.`;
    case 'space':
      return `GritShip did not run the checks on ${when}, because less than 2 GB was free on this Mac. Free some space, then run the checks again.`;
    case 'failed':
      return `GritShip could not run the checks on ${when}${quoted(checks.detail)}.`;
  }
}

/**
 * What GritShip made of the commands of the site that Beacon named for its change. null when it
 * named none, and before they ran.
 */
export function sited(did: Forged | undefined): string | null {
  const commands = did?.ok ? did.commands : undefined;
  const end = commands?.end;
  if (!commands || !end) return null;
  const listed = (names: readonly string[]) => {
    const all = names.map((name) => `"${name}"`).join(', ');
    return names.length === 1 ? `the command ${all}` : `the commands ${all}`;
  };
  const count = (files: number) => (files === 1 ? 'one file' : `${files} files`);
  if (!end.ok) {
    return end.why === 'large'
      ? `GritShip added no file of ${listed(commands.scripts)} of the site: they would be more than it adds to a change.`
      : `GritShip added no file of ${listed(commands.scripts)} of the site, since it could not tell or keep what was written${quoted(end.detail)}.`;
  }
  const { files, left, alone = [] } = end;
  const ran = commands.scripts.filter((name) => !alone.includes(name));
  const said: string[] = [];
  if (ran.length) {
    said.push(
      `GritShip ran ${listed(ran)} of the site for Beacon, and added ${files.length ? count(files.length) : 'no file'} to this change.`,
    );
  }
  if (left) {
    said.push(
      `It left out ${count(left)}, such as a link, a file that git ignores or filters, one that names a folder of this Mac, or one that is written differently each time.`,
    );
  }
  if (alone.length) {
    said.push(
      `GritShip did not run ${listed(alone)} of the site on this change, since ${alone.length === 1 ? 'it fails' : 'they fail'} on the repo without this change too.`,
    );
  }
  return said.join(' ');
}

/** True when the checks say that something is wrong: one failed, or they could not be run. */
export function amiss(checks: Checks | undefined): boolean {
  if (!checks) return false;
  if (checks.ran) return !!checkGap(checks) || checks.steps.some((step) => !step.ok && !step.alone);
  return checks.why !== 'none' && checks.why !== 'manager';
}

const took = (secs: number) =>
  secs < 1 ? 'under 1 s' : secs < 60 ? `${secs} s` : `${Math.floor(secs / 60)} min ${secs % 60} s`;

/** The checks one by one: the ones that ran, with how they ended, and then the ones that did not. */
export function rows(
  checks: Checks | undefined,
): { name: string; said: string; state: 'passed' | 'failed' | 'left' }[] {
  if (!checks?.ran) return [];
  return [
    ...checks.steps.map((step) =>
      step.empty
        ? { name: step.name, said: 'no tests ran', state: 'left' as const }
        : step.ok
          ? { name: step.name, said: `passed in ${took(step.secs)}`, state: 'passed' as const }
          : step.alone
            ? // Set aside like a check that did not run: it says nothing about the change.
              { name: step.name, said: 'fails without this change too', state: 'left' as const }
            : {
                name: step.name,
                said: `failed after ${took(step.secs)}`,
                state: 'failed' as const,
              },
    ),
    ...checks.steps
      .filter((step) => step.ok && !step.empty)
      .flatMap((step) =>
        (step.regressions ?? []).map((file) => ({
          name: file,
          said: 'Regression test passed',
          state: 'passed' as const,
        })),
      ),
    ...checks.left.map((name) => ({ name, said: 'not run', state: 'left' as const })),
  ];
}

/** What was printed by the check that failed, or by the tool that could not install the packages. */
export function printout(checks: Checks | null | undefined): string | null {
  if (!checks) return null;
  // What a check printed that fails without the change too is on the task about that check.
  if (checks.ran) return checks.steps.find((step) => !step.ok && !step.alone)?.out ?? null;
  return checks.why === 'install' ? checks.detail : null;
}

/** A name that can stand in a command as it is. A check can give a service any name. */
const usable = (name: string) => /^[\w.-]+$/.test(name);

/**
 * What to say when macOS was told to switch a background service off or on while the checks
 * ran, or while `script` tested the live site. Both can ask for that from inside their box. The
 * first line says what happened, and one line follows for each service. Empty when no mark
 * changed.
 */
export function switched(checks: Checks | null | undefined, script?: string): string[] {
  const marks = checks?.marks;
  if (!marks) return [];
  const own = script && `your script ${script}`;
  if (marks === 'unread') {
    return [
      `GritShip could not read which background services of this Mac are marked as switched off. So it cannot say whether ${own ?? 'a check'} changed a mark. This lists the marks: launchctl print-disabled gui/$(id -u)`,
    ];
  }
  const all = marks.changed.length + marks.more;
  const how = (verb: string, goal: string, name: string) =>
    usable(name)
      ? ` To switch it ${goal}, run this in the Terminal: launchctl ${verb} gui/$(id -u)/${name}`
      : ' Its name holds letters that do not belong in a command, so none is given here.';
  const said = [
    `While ${own ?? 'the checks'} ran, macOS was told to switch ${all === 1 ? 'a background service' : `${all} background services`} of this Mac off or on. ${own ? 'A script' : 'A check'} can do that. So can you, or another program. GritShip changed nothing.`,
    ...marks.changed.map(({ name, off, was }) => {
      const service = `"${named(name)}"`;
      if (off)
        return `${service} is now marked as switched off. macOS does not load it the next time, for example after a restart.${how('enable', 'on again', name)}`;
      if (was === true)
        return `${service} was switched off, and is now marked as switched on.${how('disable', 'off again', name)}`;
      return `${service} is now marked as switched on. It had no mark before. That changes something only for a service whose own file says that it is switched off.`;
    }),
  ];
  if (marks.more > 0) {
    said.push(
      `${marks.more === 1 ? 'One more mark' : `${marks.more} more marks`} changed. This lists all marks: launchctl print-disabled gui/$(id -u)`,
    );
  }
  return said;
}

/**
 * What Forge did about a check that failed on its change: how often it corrected the change,
 * and why it corrected it no further. null when there is nothing to say.
 */
export function mended(did: Forged | undefined): string | null {
  if (!did?.ok || !did.fixes) return null;
  const who = label(did.worker ?? 'forge');
  const { made, stop, detail, flaky } = did.fixes;
  const again = made ? ' again' : '';
  // Why Forge or Beacon stopped is news only while a check fails: the checks can pass when they run again.
  const open = did.checks?.ran === true && did.checks.steps.some((step) => !step.ok && !step.alone);
  const said: string[] = [];
  if (made) {
    said.push(
      `${who} corrected its change ${made === 1 ? 'once' : `${made} times`} after a check failed.`,
    );
  }
  if (flaky) {
    // Worth a look of the owner: a check that fails now and then fails on other changes too.
    said.push(
      `The check "${flaky}" failed once and passed when it ran again on the same change. What ${who} said of it is under this task.`,
    );
  }
  switch (open ? stop : undefined) {
    case undefined:
      break;
    case null:
      said.push(`A check still fails, and ${who} does not try again by itself.`);
      break;
    case 'round':
      said.push(
        `A check fails now as it did before an earlier correction, and ${who} does not try again by itself.`,
      );
      break;
    case 'blocked':
      said.push(
        `${who} was asked to correct the change${again}, and did not. Its reason is under this task.`,
      );
      break;
    case 'same':
      said.push(`${who} was asked to correct the change${again}, and changed no file.`);
      break;
    case 'later':
      said.push(`No AI could correct the change${again}${quoted(detail)}. Try again later.`);
      break;
    case 'failed':
      said.push(`${who} could not correct the change${again}${quoted(detail)}.`);
      break;
    case 'marks':
      said.push(
        `${who} did not try to correct the change${again}, because a background service was switched off or on while the checks ran. Look at the change first.`,
      );
      break;
    case 'time':
      said.push(
        `${who} did not try to correct the change${again}, because it had worked on this task for ${LASTS} minutes.`,
      );
      break;
  }
  return said.join(' ') || null;
}

/** Why the change is not revised as the owner asked. null when the last revision went well, and without one. */
export function unrevised(did: Forged | undefined, zone?: string): string | null {
  const none = did?.ok ? did.unrevised : undefined;
  if (!did || !none) return null;
  const who = label(did.worker ?? 'forge');
  const when = moment(none.at, zone);
  const why = {
    blocked: `${who} did not revise the change on ${when}. Its reason is under this task.`,
    same: `${who} was asked to revise the change on ${when}, and changed no file.`,
    later: `No AI could revise the change on ${when}${quoted(none.detail)}. Try again later.`,
    failed: `${who} could not revise the change on ${when}${quoted(none.detail)}.`,
  }[none.stop];
  return `${why} The change is as it was before.`;
}

/** Which tool did a reading. */
const toolOf = (by: Reading['by']) => toolName(by, 'Gemini through agy');

/** What came of the reading of a corrected change. */
function reread(again: Reading | Unread | undefined, zone?: string): string {
  if (!again) return 'Nobody read the corrected change.';
  const when = moment(again.at, zone);
  if (!again.read) {
    return again.why === 'later'
      ? `No model could read the corrected change on ${when}${quoted(again.detail)}.`
      : `The reading of the corrected change failed on ${when}${quoted(again.detail)}.`;
  }
  const { length } = again.found;
  const what = !length
    ? 'nothing that must be corrected'
    : `${length === 1 ? 'one thing' : `${length} things`} to correct, listed below`;
  return `${toolOf(again.by)} read the corrected change on ${when} and found ${what}.`;
}

/**
 * What a second model said of a change after it read it, with what it found, or null when no
 * reading was asked for. `open` is true while something that it found stands uncorrected, and
 * when nobody read the change. After a correction that was read too, the list is of that reading.
 */
export function second(
  did: Forged | undefined,
  zone?: string,
): { said: string; found: string[]; open: boolean } | null {
  const review = did?.ok ? did.review : undefined;
  if (!did?.ok || !review) return null;
  const agent = label(did.worker ?? 'forge');
  const when = moment(review.at, zone);
  if (!review.read) {
    return {
      said:
        review.why === 'later'
          ? `No second model could read the change on ${when}${quoted(review.detail)}. Nobody has read it yet.`
          : `The second reading of the change failed on ${when}${quoted(review.detail)}. Nobody has read it yet.`,
      found: [],
      open: true,
    };
  }
  const tool = toolOf(review.by);
  // The tool that wrote a change reads it only when no other could. That is no second model.
  const who =
    review.by === did.by
      ? `No second model could read the change. ${tool}, which wrote it, read it again in a job of its own on ${when}`
      : `A second model, ${tool}, read the change on ${when}`;
  const { found, then, detail, left, again } = review;
  if (!found.length) {
    return { said: `${who} and found nothing that must be corrected.`, found, open: false };
  }
  const one = found.length === 1;
  const them = one ? 'it' : 'them';
  // The list below is of the newest reading that found something.
  const newest = then === 'fixed' && again?.read && again.found.length > 0;
  const said = [
    `${who} and found ${one ? 'one thing' : `${found.length} things`} to correct${newest ? '' : ', listed below'}.`,
  ];
  switch (then) {
    case null:
      break;
    case 'fixed':
      said.push(
        left
          ? `${agent} corrected its change after that, and did not follow ${one ? 'it' : `number ${left.join(', ')}`}. Its reason is under this task. Nobody read the corrected change.`
          : `${agent} corrected its change after that. ${reread(again, zone)}`,
      );
      break;
    case 'blocked':
      said.push(
        `${agent} was asked to correct ${them}, and did not. Its reason is under this task.`,
      );
      break;
    case 'same':
      said.push(`${agent} was asked to correct ${them}, and changed no file.`);
      break;
    case 'later':
      said.push(`No AI could correct ${them}${quoted(detail)}. Try again later.`);
      break;
    case 'failed':
      said.push(`${agent} could not correct ${them}${quoted(detail)}.`);
      break;
    case 'marks':
      said.push(
        `${agent} did not try to correct ${them}, because a background service was switched off or on while the checks ran. Look at the change first.`,
      );
      break;
    case 'time':
      said.push(
        `${agent} did not try to correct ${them}, because it had worked on this task for ${LASTS} minutes.`,
      );
      break;
  }
  return {
    said: said.join(' '),
    found: newest ? again.found : found,
    open: then !== 'fixed' || left !== undefined || newest === true || again?.read === false,
  };
}

/** How the user makes a pull request when GritShip has none. */
const BY_HAND =
  'The button at the top opens the page of GitHub on which you make the pull request, with the words of the task filled in.';

/**
 * What the screen says of the way of a change to GitHub, or null for work that left no change.
 * `sent` is true when the branch of the task is on GitHub and no release brought the change to the
 * main branch: `next` then has the button for the pull request.
 */
export function shipped(
  did: Forged | undefined,
  zone?: string,
): { said: string; problem: boolean; sent: boolean } | null {
  if (!did?.ok) return null;
  const push = did.pushed;
  if (!push) {
    const button = 'The button at the top commits it and pushes its branch to GitHub.';
    return {
      said: did.held?.some(({ stops }) => stops === 'push')
        ? `GritShip pushed nothing: there is something in this change to look at first. ${button}`
        : `GritShip pushed nothing. It commits a change and pushes its branch by itself only when no check failed because of the change, the second reading left nothing to correct and nothing in the change holds it back. Look at this change first. ${button}`,
      problem: false,
      sent: false,
    };
  }
  const when = moment(push.at, zone);
  if (push.ok) {
    const said = `GritShip committed the change and pushed the branch ${did.branch} to GitHub on ${when}.`;
    // The pull request brought it to the main branch, and the line of the pull request says so.
    if (did.opened?.ok && did.opened.end?.as === 'merged') {
      return { said, problem: false, sent: true };
    }
    // The main branch holds the commit then, also after an undo: GitHub has nothing to pull.
    if (did.released?.ok) return { said, problem: false, sent: false };
    // When GritShip tried for a pull request, what came of it is said in a line of its own.
    const next = did.opened ? '' : ` ${BY_HAND}`;
    return { said: `${said} Nothing reached the main branch.${next}`, problem: false, sent: true };
  }
  const said = (() => {
    switch (push.why) {
      case 'identity':
        return `GritShip committed nothing on ${when}: git on this Mac has no name or no email to put on a commit. Set both in Terminal, with git config --global user.name and git config --global user.email. Then try the push again.`;
      case 'access':
        return `GitHub did not let git on this Mac write to the repo on ${when}${quoted(push.detail)}. Sign git in to an account that may write to this repo, then try the push again.`;
      case 'offline':
        return `GitHub could not be reached on ${when}${quoted(push.detail)}. Nothing was pushed. Try again later.`;
      case 'moved':
        return `GritShip pushed nothing on ${when}. The branch ${did.branch} on GitHub holds something that GritShip did not push, and GritShip writes over nothing of others. Delete that branch on GitHub or give it another name, then try the push again.`;
      case 'secret':
        return `GritShip pushed nothing on ${when}: the change holds ${push.detail ?? 'a secret'}. Have ${label(did.worker ?? 'forge')} do the task again without it. If it is no secret, commit the change and push its branch yourself, in its folder.`;
      case 'failed':
        return `The push failed on ${when}${quoted(push.detail)}. Nothing was pushed.`;
    }
  })();
  return { said, problem: true, sent: false };
}

/**
 * What the screen says of the pull request of a change, or null when GritShip did not try for
 * one. GritShip asks GitHub from time to time, so the line says when it was open: the user can
 * have merged it since.
 */
export function pulled(
  did: Forged | undefined,
  zone?: string,
): { said: string; problem: boolean } | null {
  const pull = did?.ok ? did.opened : undefined;
  if (!pull) return null;
  const when = moment(pull.at, zone);
  if (pull.ok && pull.end) {
    const start = `Pull request ${pull.number} for this change was`;
    const then = moment(pull.end.at, zone);
    return pull.end.as === 'merged'
      ? { said: `${start} merged on GitHub on ${then}. The task closed as done.`, problem: false }
      : {
          said: `${start} closed on GitHub on ${then}, and not merged. Close this task, or revise the change.`,
          problem: false,
        };
  }
  if (pull.ok) {
    return {
      said: `Pull request ${pull.number} for this change was open on GitHub on ${when}. The button at the top opens it. Use Pull requests to review it with Sentinel.`,
      problem: false,
    };
  }
  const why = (() => {
    switch (pull.why) {
      case 'tool':
        return `GritShip made no pull request on ${when}: gh, the command-line tool of GitHub, is not on this Mac. To have GritShip make the next one, install gh from cli.github.com, and run gh auth login in Terminal.`;
      case 'access':
        return `GritShip made no pull request on ${when}. gh, the command-line tool of GitHub, has no sign-in on this Mac that may make one in this repo${quoted(pull.detail)}. To have GritShip make the next one, run gh auth login in Terminal, with an account that may write to this repo.`;
      case 'offline':
        return `GitHub could not be reached for the pull request on ${when}${quoted(pull.detail)}.`;
      case 'failed':
        // gh can have made one and not named it, so this does not say that there is none.
        return `GritShip got no pull request from gh, the command-line tool of GitHub, on ${when}${quoted(pull.detail)}.`;
    }
  })();
  return { said: `${why} GritShip does not try again by itself. ${BY_HAND}`, problem: true };
}

/**
 * What the user looks at first in a change, with the line above that list. Null when there is
 * nothing, and for a change that is on the main branch.
 */
export function watched(did: Forged | undefined): { said: string; list: string[] } | null {
  if (!did?.ok || !did.held?.length || did.released?.ok) return null;
  if (did.opened?.ok && did.opened.end?.as === 'merged') return null;
  return {
    said: did.pushed?.ok
      ? 'GritShip puts no such change on the main branch by itself. Before you merge it, look at this:'
      : 'Look at this first:',
    list: did.held.map(({ said }) => said),
  };
}

/** What the button says that opens a page of GitHub for a pushed change. */
export function way(did: Forged | undefined): string {
  return did?.ok && did.opened?.ok
    ? `Open pull request ${did.opened.number}`
    : 'Open the pull request page';
}

/** Why the script of the owner did not run against the live site. */
function unproven(end: Extract<Checks, { ran: false }>): string {
  switch (end.why) {
    case 'none':
      return 'the released commit has no script of that name in its package.json.';
    case 'manager':
      return 'the repo has no lockfile of npm, pnpm, yarn or bun, and GritShip installs only what such a file names.';
    case 'tools':
      return `GritShip found no ${end.detail ?? 'node and npm'} on this Mac.`;
    case 'install':
      return 'the packages of the project could not be installed.';
    case 'space':
      return 'less than 2 GB was free on this Mac.';
    case 'failed':
      return `it could not be started${quoted(end.detail)}.`;
  }
}

/**
 * What the screen says of the release of a change, or null when none was tried. `watching` is
 * true while GritShip looks at the live page after the release, or the script of the owner
 * tests the live site.
 */
export function launched(
  did: Forged | undefined,
  watching: boolean,
  zone?: string,
): { said: string; problem: boolean } | null {
  const out = did?.ok ? did.released : undefined;
  if (!did?.ok || !out) return null;
  const when = moment(out.at, zone);
  if (!out.ok) {
    const why = (() => {
      switch (out.why) {
        case 'down':
          return `GritShip did not release the change on ${when}: the live page ${out.url} gave no answer before the release, so a look at it afterwards would prove nothing.`;
        case 'moved':
          return `GritShip did not release the change on ${when}: the main branch on GitHub got other commits after ${label(did.worker ?? 'forge')} began, and GritShip forces nothing.`;
        case 'guarded':
          return `GitHub did not take the change on the main branch on ${when}${quoted(out.detail)}. A rule of the repo protects that branch.`;
        case 'access':
          return `GitHub did not let git on this Mac write to the main branch on ${when}${quoted(out.detail)}.`;
        case 'offline':
          return `GitHub could not be reached for the release on ${when}${quoted(out.detail)}.`;
        case 'failed':
          return `The release failed on ${when}${quoted(out.detail)}.`;
      }
    })();
    return { said: `${why} The change stays on its branch, for a pull request.`, problem: true };
  }
  const pushed = `GritShip pushed the change to the main branch ${out.base} on ${when}.`;
  if (out.test === 'unmonitored')
    return {
      said: pushed + ' No live URL was configured, so deployment was not verified.',
      problem: false,
    };
  const hand = `To undo the release by hand, revert the commit ${out.commit.slice(0, 10)} on the main branch.`;
  const status = !out.deployment
    ? ''
    : confirmed(out)
      ? ' The live page reported commit ' +
        out.commit.slice(0, 10) +
        ' on ' +
        moment(out.deployment.at, zone) +
        '.'
      : out.deployment.revision
        ? ' The live page reported a different commit. Check the deployment before continuing.'
        : ' Deployment unconfirmed. Set the X-GritShip-Commit response header on the live HTTPS page to the full Git commit ID.';
  const held = `${pushed} The live page ${out.url} still answered 10 minutes later.${status}`;
  const trial = out.trial;
  const failed = trial?.end?.ran === true && trial.end.steps.some((step) => !step.ok);
  if (out.test === 'held' && !trial && out.expectsTrial)
    return { said: held + ' The live script did not run. Review the release.', problem: true };
  if (out.test === 'held' && !trial) {
    return {
      said: `${held} That shows that the page is up. It does not show that the change is right.`,
      problem: !!out.deployment?.revision && !confirmed(out),
    };
  }
  if (trial && !failed) {
    const { script, end } = trial;
    if (end?.ran) {
      return {
        said: `${held} Your script ${script} passed against the live site on ${moment(end.at, zone)}. That shows only what the script tests.`,
        problem: false,
      };
    }
    if (end) {
      return {
        said: `${held} Your script ${script} did not run: ${unproven(end)} That says nothing about the live site, and the release stays.`,
        problem: true,
      };
    }
    return watching
      ? {
          said: `${held} GritShip now runs your script ${script} against the live site. This can take a few minutes. When the script fails, GritShip undoes the release. Do not quit GritShip until then.`,
          problem: false,
        }
      : {
          said: `${held} The run of your script ${script} did not end: the app was closed before. Look at ${out.url} yourself. ${hand}`,
          problem: true,
        };
  }
  if (out.test === null) {
    if (watching) {
      return {
        said: `${pushed} It now looks at ${out.url} every 30 seconds, for 10 minutes. When the page stops answering, GritShip undoes the release. Do not quit GritShip until then.`,
        problem: false,
      };
    }
    const closed = `${pushed} The look at the live page did not end: the app was closed, or this Mac had no network for an hour.`;
    const seen = out.seen;
    if (!seen) return { said: `${closed} Look at ${out.url} yourself. ${hand}`, problem: true };
    return seen.up
      ? {
          said: `${closed} When GritShip started again, it looked at ${out.url} for 10 more minutes, and the page still answered on ${moment(seen.at, zone)}. That shows that the page is up. It does not show that the change is right.`,
          problem: false,
        }
      : {
          said: `${closed} When GritShip started again, it looked at ${out.url} once more, and on ${moment(seen.at, zone)} the page had stopped answering. GritShip did not undo the release: it does not know what happened to the page while the app was closed. ${hand}`,
          problem: true,
        };
  }
  const broke = trial
    ? `${held} Then your script ${trial.script} failed against the live site.`
    : `${pushed} Then the live page ${out.url} stopped answering.`;
  const undo = out.undo;
  if (!undo) return { said: `${broke} The release was not undone. ${hand}`, problem: true };
  if (undo.ok) {
    return {
      said: `${broke} GritShip undid the release on ${moment(undo.at, zone)}: the main branch got one more commit, which puts the files back as they were. Nothing was forced. Your host may need some minutes until the page shows that. The change is still on the branch ${did.branch}.`,
      problem: true,
    };
  }
  const why = (() => {
    switch (undo.why) {
      case 'moved':
        return 'the main branch got other commits since, and GritShip forces nothing.';
      case 'guarded':
        return `GitHub did not take the commit that undoes it${quoted(undo.detail)}.`;
      case 'access':
        return `GitHub did not let git on this Mac write to the main branch${quoted(undo.detail)}.`;
      case 'offline':
        return `GitHub could not be reached${quoted(undo.detail)}. If this Mac lost its connection, the page may be fine.`;
      case 'failed':
        return undo.detail ? `git said "${undo.detail}".` : 'git did not say why.';
    }
  })();
  return { said: `${broke} GritShip could not undo the release: ${why} ${hand}`, problem: true };
}

/** What the release switch of a project does, said next to it. */
export function mandate(release: Release): string {
  const what =
    'unless you require pull requests, an eligible change can go straight to the main branch without a person reading it first. That is a change on which every check passed, in which a second AI model found nothing to correct, and in which there is nothing for you to look at first, such as a changed script of package.json, a new package, a test that is left out or a change of the database. Any other change waits for you. The following applies to direct releases.';
  const test = (page: string) =>
    `GritShip looks at ${page} before the release and for 10 minutes after it, and undoes a release after which the page stops answering. That the page answers does not show that a change is right.`;
  if (release.on && !release.url)
    return 'Eligible changes go to main without a live page check or automatic rollback. Add a live URL in Settings to monitor releases.';
  return release.on && release.url
    ? `Forge and Beacon release by themselves for this project: ${what} ${test(release.url)} To name another page, change "Live website URL" in Settings.`
    : `With this switch on, Forge and Beacon release by themselves: ${what} ${test('the live page')} To switch it on, name the live page of the product. GritShip looks at it once, and it must answer.`;
}

/** What the script of the owner is and does, said next to its field: one text for each paragraph. */
export function proof(release: Release): string[] {
  const what = release.script
    ? `The script ${release.script} of package.json tests the live site after each release.`
    : 'You can name a script of package.json that tests the live site after each release.';
  return [
    `${what} GritShip runs it once, when the live page still answered 10 minutes after the release. When the script fails, or takes longer than 5 minutes, GritShip undoes the release. When it could not run, the release stays, and the task says why.`,
    'The script runs on a copy of the released commit, shut in like the checks. It reads no file of yours and gets no secret. Over https it reaches the host of the live page. When the site sends a visitor of that page on to another host, it reaches that one too. It reaches no other computer. The address of the live page is in the variable LIVE_URL. The fetch of Node.js 22.21 or later works there, and so does curl. A test that starts a browser, such as a test of a page with Playwright, does not.',
    'The script is the one of the released commit. So a change of Forge or Beacon can also change what the script tests.',
  ];
}

/** Why the release switch was not turned, or the script not taken. */
export function unturned(why: Unturned): string {
  switch (why) {
    case 'unknown':
      return trouble(why, null);
    case 'repo':
      return 'This project has no repo, so there is nothing to release.';
    case 'link':
      return 'This is not the address of a page on the web. Type one such as www.your-product.com.';
    case 'down':
      return 'The page gave no answer, or it answered with an error or asked for a sign-in. The switch stays as it was: GritShip tests a release on a page that answers.';
    case 'changed':
      return 'The project settings changed during verification. Check the current settings before trying again.';
    case 'workflow':
      return 'Use a local path, then click, fill or expect. End with an expectation.';
    case 'script':
      return 'This is not the name of a script. Type one as it stands in the package.json of the repo, such as test:live. It has at most 64 letters, digits and the signs : _ . - and does not begin with a dash.';
  }
}

/** What the button says that pushes a change. Null when there is nothing left to push. */
export function ship(did: Forged | undefined): string | null {
  if (!did?.ok || did.pushed?.ok) return null;
  // The next push of the same change would end the same way.
  if (did.pushed?.why === 'secret') return null;
  return did.pushed ? 'Try the push again' : 'Commit and push the branch';
}

/** The one thing that comes next for a task with Forge. */
export interface Next {
  /** wait: Forge is at work on it. pull: open the pull request. push: push the change. code: have Forge work. */
  act: 'wait' | 'pull' | 'push' | 'code';
  /** What its button says. */
  text: string;
}

/**
 * The first thing that fits a task, or null. The screen puts it in its head, and draws no second
 * button for it. `at` is the number of the task that Forge works on, or null.
 */
export function next(
  task: Pick<Task, 'id' | 'auto' | 'closed' | 'outside' | 'forged'>,
  project: Pick<Project, 'repo'>,
  at: number | null,
  worker: Worker = 'forge',
): Next | null {
  if (at === task.id) return { act: 'wait', text: offer(task, at, worker) };
  if (shipped(task.forged)?.sent) return { act: 'pull', text: way(task.forged) };
  const push = ship(task.forged);
  if (push) return { act: 'push', text: push };
  return able(task, project) ? { act: 'code', text: offer(task, at, worker) } : null;
}

/**
 * What the button says that has Forge or Beacon go on with the change of a task, or null where
 * it does not fit: only a change with a check that fails because of it is corrected, and only
 * on a task that an agent may take.
 */
export function remedy(
  task: Pick<Task, 'auto' | 'closed' | 'outside' | 'forged'>,
  project: Pick<Project, 'repo'>,
): string | null {
  const change = task.forged?.ok ? task.forged : undefined;
  const checks = change?.checks;
  const broke = checks?.ran === true && checks.steps.some((step) => !step.ok && !step.alone);
  // The agent that made the change corrects it.
  return broke && able(task, project)
    ? `Have ${label(change?.worker ?? 'forge')} correct it`
    : null;
}

/** What the button of the checks says. */
export function recheck(checks: Checks | undefined): string {
  return checks ? 'Run the checks again' : 'Run the checks';
}

/** The lines that were added to a file and taken out of it, as its row says. */
export function tally(file: Filed): string {
  return file.added === null || file.removed === null
    ? 'not text'
    : `+${file.added} −${file.removed}`;
}

/** The changed files that the list does not name. */
export function rest(more: number): string {
  return more === 1
    ? 'One more file was changed. The list does not name it.'
    : `${more} more files were changed. The list does not name them.`;
}

const seen = (letter: string) => `\\u{${(letter.codePointAt(0) ?? 0).toString(16)}}`;

/**
 * The path of a file with every letter in sight. A name comes from the AI, and a letter that
 * cannot be seen can turn the others around, so that one name reads as another.
 */
export function named(path: string): string {
  return path.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu, seen);
}

/**
 * The text of a change with every letter in sight. Its tabs and its line ends stay, and so does the
 * mark that gives a sign such as ⚠ its colors.
 */
export function plain(text: string): string {
  return text.replace(
    /(?![\n\t]|\r\n|(?<=\p{Extended_Pictographic})\ufe0f)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu,
    seen,
  );
}

/** One line of the text of a change. head: what git says about the file and the place in it. */
export interface Marked {
  text: string;
  kind: 'head' | 'same' | 'added' | 'removed';
}

/** The text of a change line by line, with every letter in sight. */
export function marked(text: string): Marked[] {
  let inside = false;
  return plain(text)
    .replace(/\n$/, '')
    .split('\n')
    .map((line) => {
      // Above the first place, a line with these signs names the file. Under it, it is one of the file.
      if (line.startsWith('@@')) inside = true;
      if (!inside || /^[@\\]/.test(line)) return { text: line, kind: 'head' };
      const kind = line.startsWith('+') ? 'added' : line.startsWith('-') ? 'removed' : 'same';
      return { text: line, kind };
    });
}

/** What is said under the changes to a file, or null when they are shown whole. */
export function shown(patch: Patch, worker: Worker = 'forge'): string | null {
  if (!patch.ok) {
    return patch.why === 'gone'
      ? `This change is not in its folder any more. Discard it, or have ${label(worker)} start again.`
      : `git could not show this change${quoted(patch.detail)}.`;
  }
  if (patch.cut) return 'This is the start of the change. The file in the folder holds all of it.';
  return patch.text ? null : 'git shows no change to this file now.';
}
