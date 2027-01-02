// What the app's main process and its page tell each other about the board of a project: its
// tasks, the run of Radar that adds them, and what the owner does with them. Types only: the
// page gets no code from here.
import type { WorkflowResult } from './workflow';
import type { EngineName } from './ai';
import type { FeatureDecision } from './feature';
import type { Unfetched } from './mail';
import type { Load, Speed } from './speed';

/** p1: broken or unsafe now. p2: a clear improvement. p3: nice to have. */
export type Priority = 'p1' | 'p2' | 'p3';

/** What kind of work a task asks for: code (handled by Forge) or content (handled by Beacon). */
export type TaskKind = 'code' | 'content';

/** An agent that edits repository files for a task: Forge for code, Beacon for content. */
export type Worker = 'forge' | 'beacon';

/** How the owner closed a task. */
export interface Closed {
  /** When, as an ISO date. */
  at: string;
  /** done: it is finished. unwanted: the owner does not want it, and Radar never files it again. */
  as: 'done' | 'unwanted';
}

/** A check of the project that fails on the repo as it is, as the task about it holds it. */
export interface Repairs {
  /** A newer failure of this script has its own work. Keep the original PR intact. */
  replacedBy?: number;
  /** The script of package.json. */
  script: string;
  /** What it printed on the repo without any change: all of it, or the beginning and the end. */
  out: string | null;
  /** A scheduled check of the default branch. An inconclusive attempt has no commit. */
  base?: { at: string; commit: string | null; passed: boolean };
}

/** Attempts at a task that ended the same way, one after the other, in a fully autonomous project. */
export interface Stuck {
  /** When Helm saw the last one end, as an ISO date. */
  at: string;
  /** How they ended, and what the agent gave as the reason. */
  said: string;
  /** There after the third one. Helm then leaves the task alone, as `setAside` in stuck.ts tells. */
  aside?: true;
}

/** What was written under a task: by the owner, by Helm in answer, or by Forge or Beacon about its work. */
export interface Note {
  /** When, as an ISO date. */
  at: string;
  text: string;
  /** The agent that wrote it. Not there when the owner did. */
  by?: 'helm' | 'forge' | 'beacon';
  /** True when Helm asks the owner something here. The task then waits for the answer. */
  asks?: true;
  /**
   * Two to four answers that the owner can send with one click. Only there beside `asks`, and not
   * there when Helm gave none: the owner writes the answer then.
   */
  choices?: string[];
}

/** One file that Forge changed. */
export interface Filed {
  /** Its path in the repo, as git names it. */
  path: string;
  /** The lines that were added. Null for a file that is no text. */
  added: number | null;
  /** The lines that were taken out. Null for a file that is no text. */
  removed: number | null;
}

/** Why Forge began its work on a task and left no change. */
export type Unforged =
  /** No model did the job now. `detail` holds what the tools said. */
  | 'later'
  /** The AI said that it cannot do the task as it stands. Its reason is under the task. */
  | 'blocked'
  /** The AI answered, and no file of the repo was changed. */
  | 'empty'
  /** The AI left something in the folder that git could be made to run. `detail` names it. */
  | 'unsafe'
  /** Anything else. `detail` holds the reason. */
  | 'failed';

/** How one check of a project ended on a change. */
export interface Step {
  /** The script of package.json that was run. */
  name: string;
  ok: boolean;
  /** How long it ran, in seconds. */
  secs: number;
  /** What it printed, or its beginning and its end. Kept only for a step that failed. */
  out: string | null;
  /**
   * There on a step that failed when its script fails on the repo without the change too. Such
   * a step says nothing about the change, and the checks after it ran.
   */
  alone?: true;
  /**
   * There on a step that ended well without one test, although the repo has a file with tests:
   * each was skipped, or none was chosen. Such a step does not prove that the change works.
   */
  empty?: true;
  /** Recognized passing regression suites, without the rest of the reporter output. */
  regressions?: string[];
  /** Transient result from running the overlaid test by itself in the sandbox. */
  assertion?: string;
}

/** Why no check ran on a change. */
export type Unchecked =
  /** The project has no package.json, or it names none of the scripts that GritShip runs. */
  | 'none'
  /**
   * The repo has no lockfile that GritShip knows, so GritShip cannot tell how to install the
   * packages. `detail` is null. A board that was written before GritShip could use pnpm, yarn
   * and bun can name one of them there.
   */
  | 'manager'
  /**
   * A tool was not found on this Mac. `detail` names the tool that the lockfile asks for, or is
   * null when node or npm is missing.
   */
  | 'tools'
  /** The packages could not be installed. `detail` holds the end of what the tool printed. */
  | 'install'
  /** The disk of this Mac is almost full, so there was no room for the copy or for its packages. */
  | 'space'
  /** Anything else. `detail` holds the reason. */
  | 'failed';

/** A background service of the Mac whose mark at launchd is another one after the checks than before. */
export interface Mark {
  /** The name of the service, as launchd has it. */
  name: string;
  /** What the mark says now. true: the service is switched off, and macOS does not load it. */
  off: boolean;
  /** What the mark said before the checks. null: the service had no mark. */
  was: boolean | null;
}

/**
 * The marks that changed while the checks ran. A check can ask launchd for that from inside
 * its box. `changed` names 20 at most, and `more` counts the rest.
 */
export interface Marks {
  changed: Mark[];
  more: number;
}

/**
 * How the checks of the project ended on a change of Forge. They stop at the first one that
 * fails because of the change: `left` names the ones that did not run after it. One that fails
 * without the change too does not stop them. `marks` is there only when a mark of
 * a background service changed meanwhile, and is 'unread' when GritShip could not read the
 * marks. Without it, no mark changed, or no step ran.
 */
export type Checks =
  | {
      ran: true;
      /** A merge preview is valid only for these two commits. */
      against?: { head: string; base: string; samePatch?: true };
      workflow?: WorkflowResult;
      at: string;
      steps: Step[];
      left: string[];
      marks?: Marks | 'unread';
    }
  | { ran: false; at: string; why: Unchecked; detail: string | null; marks?: Marks | 'unread' };

/** Why Forge made no further correction after a check failed. */
export type Unfixed =
  /** The AI said that it cannot correct the change. Its reason is under the task. */
  | 'blocked'
  /** The AI answered and changed no file. */
  | 'same'
  /** No model could do the job now. `detail` holds what the tools said. */
  | 'later'
  /** Anything else. `detail` holds the reason. */
  | 'failed'
  /** A mark of a background service changed while the checks ran, so the owner looks first. */
  | 'marks'
  /** The work had taken as long as GritShip lets one piece of work take. */
  | 'time';

/**
 * Why the agent did not revise a change as the owner asked. `at` is when, as an ISO date. The
 * change is as it was before.
 */
export interface Unrevised {
  at: string;
  stop: Exclude<Unfixed, 'marks' | 'time'>;
  detail: string | null;
}

/** What Forge did about a check that failed on its change. */
export interface Fixes {
  /** How many times the AI corrected the change. */
  made: number;
  /**
   * Why it made no further correction. null: the checks passed then, or the limit was reached.
   * `round`: a check failed as it had failed before an earlier correction, so the corrections
   * went in a circle.
   */
  stop: Unfixed | 'round' | null;
  detail: string | null;
  /**
   * The check that failed once and passed when it ran again on the same change, after the AI
   * said that it could not correct the change. Such a check fails now and then.
   */
  flaky?: string;
}

/** Why a change was not pushed to GitHub. */
export type Unpushed =
  /** git on this Mac has no name or no email to put on a commit. */
  | 'identity'
  /** GitHub did not let this Mac in: git has no sign-in there, or the sign-in may not write to the repo. */
  | 'access'
  /** GitHub could not be reached. */
  | 'offline'
  /** The branch of the task on GitHub holds something that GritShip did not push. It is left as it is. */
  | 'moved'
  /** The change holds a secret. `detail` says what it is and where, and never the secret itself. */
  | 'secret'
  /** Anything else. `detail` holds the reason. */
  | 'failed';

/**
 * How the push of a change ended. `at` is when, as an ISO date. `commit` names the commit
 * that holds the change.
 */
export type Pushed =
  | {
      ok: true;
      at: string;
      commit: string;
      /** The main branch of the repo on GitHub at that moment, or null when GitHub did not name it. */
      base: string | null;
    }
  /** `commit` is null when no commit was made. */
  | { ok: false; at: string; why: Unpushed; detail: string | null; commit: string | null };

/** Why GritShip has no pull request for a branch that it pushed by itself. */
export type Unopened =
  /** gh, the command-line tool of GitHub, was not found on this Mac. */
  | 'tool'
  /** gh has no sign-in to GitHub, or its sign-in may not make a pull request in the repo. */
  | 'access'
  /** GitHub could not be reached. */
  | 'offline'
  /** Anything else. `detail` holds the reason. */
  | 'failed';

/** How a pull request ended on GitHub, and when, as an ISO date. */
export interface Pulled {
  as: 'merged' | 'closed';
  at: string;
}

/**
 * How the pull request for a pushed change came about. `at` is when, as an ISO date. `number`
 * is the one that it has on GitHub. A pull request that was open for the branch already counts
 * as made, and so does one that the owner made. `end` is not there while GitHub has it open.
 */
export type Opened =
  | {
      ok: true;
      at: string;
      number: number;
      end?: Pulled;
      routed?: string;
      /** Confirmed replacement for a worker push verified through activity. Still needs merge checks. */
      existing?: string;
    }
  | { ok: false; at: string; why: Unopened; detail: string | null };

/** Why a change was not released, or why a release was not undone. */
export type Unreleased =
  /** The live page did not answer before the release. A test of it would prove nothing then. */
  | 'down'
  /** The main branch on GitHub does not stand where GritShip last saw it. Nothing is forced. */
  | 'moved'
  /** A rule of the repo on GitHub refused the push to the main branch. */
  | 'guarded'
  /** GitHub did not let this Mac in. */
  | 'access'
  /** GitHub could not be reached. */
  | 'offline'
  /** Anything else. `detail` holds the reason. */
  | 'failed';

/**
 * How the undo of a release ended. `at` is when, as an ISO date. `commit` names the commit
 * that puts the files back as they were before the release.
 */
export type Undone =
  | { ok: true; at: string; commit: string }
  | { ok: false; at: string; why: Exclude<Unreleased, 'down'>; detail: string | null };

/**
 * What the live page did when GritShip watched it once more: the app was closed during the watch
 * of a release, and was started again. `at` is when that second watch ended, as an ISO date.
 */
export interface Seen {
  at: string;
  /** True when the page still answered at the end. False when it stopped answering. */
  up: boolean;
}

/** The test of the owner against the live site, which runs after a release whose page held. */
export interface Trial {
  /** The script of package.json that the owner named. */
  script: string;
  /**
   * How it ended, in the form of the checks: it ran as their only step, or it did not run.
   * `none` then says that the released commit has no script of that name. null: it runs now, or
   * the app was closed before its end.
   */
  end: Checks | null;
}

/**
 * How the release of a change ended. `at` is when, as an ISO date. `url` is the live page
 * that the owner named for the test.
 */
export type Released =
  | {
      ok: true;
      at: string;
      /** The commit that the main branch got, and the name of that branch. */
      commit: string;
      base: string;
      url: string;
      /**
       * How the test of the live page ended. `held`: the page still answered at the end.
       * `broke`: it stopped answering. null: the test goes on, or the app was closed before
       * its end. 'unmonitored' records a push to main without a live URL.
       */
      test: 'held' | 'broke' | 'unmonitored' | null;
      /** Only there after a test that the app did not see the end of, and a later start of the app. */
      seen?: Seen;
      /** The last HTTPS observation. A null revision means only availability was established. */
      deployment?: { at: string; revision: string | null };
      /** A restarted app must never skip or automatically repeat an owner's script. */
      expectsTrial?: true;
      /** Only there after a page that held, and when the owner named a script. */
      trial?: Trial;
      /** Only there after a page that broke, or a script of the owner that failed. */
      undo?: Undone;
    }
  | { ok: false; at: string; why: Unreleased; detail: string | null; url: string };

/** Why nobody read a change. `later`: no model could read it now. `failed`: anything else. */
export type Unread = { read: false; at: string; why: 'later' | 'failed'; detail: string | null };

/** A model's assessment, separate from checks that actually ran. */
export interface CriterionReview {
  criterion: string;
  status: 'supported' | 'failed' | 'uncertain';
  evidence: string;
}

/** One reading of a change by a second model. `at` is when, as an ISO date. */
export interface Reading {
  read: true;
  criteria?: CriterionReview[];
  at: string;
  by: EngineName;
  /** What it found wrong, the most important first. Empty when it found nothing. */
  found: string[];
  /**
   * The name that git gives to the files that were read, all of them together. Only a change with
   * these files was read. Not there on a board of an earlier GritShip.
   */
  tree?: string;
}

/** What a second model said of a change after it read it. */
export type Review =
  | (Reading & {
      /**
       * What followed from what it found. `fixed`: the AI that wrote the change corrected it.
       * Otherwise why it was not corrected. null when nothing was found, and while nothing
       * followed yet.
       */
      then: 'fixed' | Unfixed | null;
      detail: string | null;
      /** The places in `found`, from 1, that the correction did not follow. Not there without one. */
      left?: number[];
      /**
       * The reading of the corrected change. Not there when nobody read it: a check failed on it,
       * or it waits for the owner anyway.
       */
      again?: Reading | Unread;
    })
  | Unread;

/**
 * Something in a change that the owner looks at first, in a sentence. `stops` says how far the
 * change goes without that look. `push`: nothing leaves this Mac. `release`: it gets its pull
 * request, and does not go to the main branch.
 */
export interface Held {
  stops: 'push' | 'release';
  said: string;
}

/** A page of the website that looks different with a change, and the size of its two pictures. */
export interface Pictured {
  page: string;
  /** False for a page that the change adds: it has a picture after the change alone. */
  before: boolean;
  width: number;
  height: number;
}

/** Why a change has no pictures. */
export type Unpictured =
  /** No page looks different. */
  | 'same'
  /** The website could not be built without the change, so there is nothing to compare. */
  | 'before'
  /** The build left no page that a browser can show without a server. */
  | 'pages'
  /** Anything else. `detail` holds the reason. */
  | 'failed';

/**
 * The pictures of the website before and after a change. `more` counts the other pages whose own
 * text differs. `away` is there when a page wanted something from another host, which it did not get.
 */
export type Pictures =
  | { ok: true; at: string; pages: Pictured[]; more: number; away?: boolean }
  | { ok: false; at: string; why: Unpictured; detail: string | null };

/** The commands of a site that Beacon named for a change, and what GritShip made of them. */
export interface SiteCommands {
  /** The scripts of package.json, each from the list that the documents of the owner name. */
  scripts: string[];
  /**
   * How their last run ended. Not there before the checks of the change ran. A correction keeps
   * it with the files that still have the bytes of the command: the next run begins without them,
   * and the ones that it does not give again go back to what the repo has.
   */
  end?:
    | {
        ok: true;
        at: string;
        /**
         * The files that they wrote because of the change, each with the name that git gives its
         * staged bytes. At most 40, which is all that GritShip takes. A text that Beacon changed
         * too is not among them: it is a part of the change, and it is Beacon's.
         */
        files: { path: string; blob: string }[];
        /**
         * How many files the commands wrote because of the change that GritShip did not take: a
         * link, a file that git ignores or filters, one that names a folder of this Mac, one that
         * a command writes differently each time, one that you changed by hand, a text that the
         * repo holds in another state and of which GritShip cannot tell the part of the change.
         */
        left?: number;
        /** The scripts that fail on the repo without the change too. They were not run on the change. */
        alone?: string[];
      }
    | {
        ok: false;
        at: string;
        /**
         * large: they wrote more than GritShip adds to a change. failed: GritShip could not tell
         * what they wrote, or could not add it.
         */
        why: 'large' | 'failed';
        detail: string | null;
      };
}

/** What Forge or Beacon last did for a task. `at` is when, as an ISO date. */
export type Forged =
  | {
      ok: true;
      at: string;
      by: EngineName;
      /** Which agent made this change. Omitted when Forge did. */
      worker?: Worker;
      /** The branch and the folder that hold the change. They are shown, and never used as a path. */
      branch: string;
      folder: string;
      /** The files that were changed, in the order of git. A long list is cut. */
      files: Filed[];
      /** How many changed files the list leaves out. */
      more: number;
      /** Not there unless Beacon named a command of the site for this change. */
      commands?: SiteCommands;
      /** How the checks of the project ended on this change. Not there before they ran. */
      checks?: Checks;
      /** Not there when no check failed, and when the agent was not asked to work since. */
      fixes?: Fixes;
      /** Only there when the owner asked for a revision of this change, and got none. */
      unrevised?: Unrevised;
      /** Not there while a check fails on the change, and when no second model is there. */
      review?: Review;
      /** Not there when nothing in the change needs a look of the owner, and while its checks fail. */
      held?: Held[];
      /** Not there when the project has no build, when a check fails, and before they were tried. */
      pictures?: Pictures;
      /** Test that reproduced this defect in the original tree. */
      regression?: { file: string; blob: string };
      prevention?: Prevention;
      /** Not there before a push of the change was tried. */
      pushed?: Pushed;
      /** While checks run, GitHub still has the previous publication. Its proof belongs to that head only. */
      repair?: {
        repo: string;
        added: string;
        published: Extract<Forged, { ok: true }>;
        /** Only recorded after verifying the older worker's actual push history. */
        existing?: true;
        /** The local branch tip and staged tree. Never replace a hand edit on retry. */
        base: string;
        tree: string;
        /** Set before git writes, so an interrupted push can be reconciled by exact commit. */
        sending?: string;
        /** The checks that fail here without the change too, and that GitHub judged on the published
         * head. They did not stop this push. Saved with `sending`, since that word of GitHub is
         * gone once the branch has the new head. */
        taken?: string[];
        tested?: string;
      };
      /** Not there unless a release of the change was tried. */
      released?: Released;
      /**
       * Not there unless a pull request was tried for: after a push that GritShip made by itself,
       * of a change that was not released.
       */
      opened?: Opened;
      /**
       * When GritShip removed the work folder and the branch on this Mac: the task was closed,
       * and GitHub holds all that was in the folder. Not there while the folder is kept.
       */
      cleared?: string;
    }
  | {
      ok: false;
      at: string;
      by?: EngineName;
      worker?: Worker;
      why: Unforged;
      detail: string | null;
    };

export type Prevention =
  | { at: string; state: 'incomplete' }
  | ({ at: string; cause: string; symbol: string; matches: number } & (
      { state: 'clear' | 'covered' } | { state: 'filed'; task: number }
    ));

/** An agent of the owner's own, as it stands on a task that it filed. */
export interface Author {
  /** Its number in the project. */
  id: number;
  /** The name that it had when it filed the task. It stays when the owner changes or removes the agent. */
  name: string;
}

export interface Initiative {
  title: string;
  acceptance: string;
  steps: number[];
  /** Radar's assessment of the combined change in the repository. */
  review?: {
    at: string;
    revision: string;
    state: 'pending' | 'incomplete' | 'met' | 'unmet';
    evidence: string;
  };
}

/**
 * What a page of another site says that a new page can state. A job that has the web and no file of
 * the project named it, and the app found the passage on that page itself.
 */
export interface Source {
  /** The address of the page. */
  source: string;
  /** Words that stood there, letter for letter. */
  passage: string;
  /** What they say, in one statement of the job. Nobody checked that it is true. */
  claim: string;
  /** The day that the page gives itself, as YYYY-MM-DD. Empty when it gives none. */
  sourceDate: string;
  /** For what the claim holds, such as a version. It can be empty. */
  limits: string;
  /** The day on which the app found the passage there, as YYYY-MM-DD. */
  checked: string;
}

/** One thing that is worth doing, in the words of the AI that found it or of the owner. */
export interface Task {
  /** The original checked draft. Rechecks and corrections cannot replace this result. */
  firstCheck?: { at: string; model: string; worker: Worker; passed: boolean };
  area?: import('./autonomy').WorkArea;
  /** Derived from the current project choice, never accepted from an agent or saved task. */
  approval?: true;
  /** Reviewed git trees whose live check failed and whose release was undone. */
  rolledBack?: string[];
  /** Stored once, on the first task. All step IDs refer to this same board. */
  initiative?: Initiative;
  defect?: true;
  /** Counted up within the project, from 1. */
  id: number;
  /** A short name for this exact problem. Radar files no second task under the name of an open one. */
  key: string;
  title: string;
  priority: Priority;
  /**
   * True when Forge (for code) or Beacon (for content) could finish it alone in the repo. Helm
   * may then assign it automatically. False: it is a note for the owner. The file has it false
   * beside `outside`. In full autonomy the board gives it as true for a page that Beacon proposed
   * from a search, as `searched` in strangers.ts has it.
   */
  auto: boolean;
  /**
   * Whether this task is code work (Forge) or content creation (Beacon). Optional for legacy
   * tasks saved before `kind` existed.
   */
  kind?: TaskKind;
  /**
   * There on a content task of Beacon that makes a page which the site does not have. In full
   * autonomy Helm begins few of them in one week.
   */
  page?: true;
  /**
   * There on a new page that Beacon writes in full autonomy: what other sites say about its subject.
   * The writer, a correction and the second reader get the same ones. Empty when none was found.
   */
  sources?: Source[];
  /** Why it matters. */
  why: string;
  /** What the agent saw, and where. */
  evidence: string;
  /** What to do. */
  todo: string;
  /** How to tell that it is done. */
  done: string;
  /** When it was added, as an ISO date. The tasks of one run have the same one as that run. */
  added: string;
  /** The tool that wrote it, or `you` for a task that the owner added. */
  by: EngineName | 'you';
  /**
   * The agent that filed it: `growth` is the id of Beacon, and an agent of the owner's own has a
   * number and a name. Not there on a task of Radar, of Helm or of the owner.
   */
  agent?: 'growth' | Author;
  /**
   * There when the run that filed it got texts that anybody can write, such as issues or mail.
   * Then a stranger can have had a part in its words, and Forge begins on it only after the owner
   * read it and pressed the button. `able` says whether Forge could finish it alone.
   */
  outside?: { able: boolean };
  /**
   * There on a task that GritShip filed itself, because a check of the project fails on the repo
   * without any change: the script of package.json, and what it printed there. Forge
   * is to repair that check, so the check counts in full on the change of this task.
   */
  repairs?: Repairs;
  /** Set when the owner closed it. Not there while it is open. */
  closed?: Closed;
  /** What the owner, Helm and Forge wrote under it, the oldest first. Not there when nothing was written. */
  notes?: Note[];
  /** What Forge last did for it. Not there when Forge never worked on it, or its change was discarded. */
  forged?: Forged;
  /** There when attempts at it ended the same way. The next request then names that as the cause. */
  stuck?: Stuck;
}

/** A task of the owner's own, as the page sends it. */
export interface Own {
  title: string;
  /** What to do. It can be empty. */
  todo: string;
  priority: Priority;
  /** Whether this is a code task (Forge) or a content task (Beacon). Defaults to code. */
  kind?: TaskKind;
}

/** Direct edits an owner can make to any task on the board. */
export interface TaskEdit {
  initiative?: Initiative | null;
  title?: string;
  priority?: Priority;
  why?: string;
  todo?: string;
  done?: string;
  auto?: boolean;
  kind?: TaskKind;
}

/** Why Radar added nothing. */
export type Unrun =
  /** No project has this name. */
  | 'unknown'
  /** No AI tool is ready. */
  | 'ai'
  /**
   * The project is a website, which only Claude Code can read, or the run searches the web, which
   * only Claude Code can do, and Claude Code is not ready.
   */
  | 'web'
  /** The project was not read yet. Radar works from what GritShip understood of it. */
  | 'unread'
  /** The board holds as many open tasks as it takes. `detail` is that number. */
  | 'full'
  /** The newest state of the repo could not be fetched. `detail` holds what git said. */
  | 'fetch'
  /** No model did the job now. `detail` holds what the tools said. */
  | 'later'
  /** Anything else. `detail` holds the reason. */
  | 'failed';

/**
 * What GritShip looks up before a run and gives to the agent. Each has this name in the request
 * of the agent and in the record of the run. `advisories`: the known faults in the packages of
 * the lockfile. The others come from GitHub. `runs`: the failed runs of GitHub Actions on the
 * main branch. `alerts`: the open alerts of Dependabot. `issues`: the open issues. `mails` comes
 * from Gmail: the newest mails that name the product. `speed` comes from no service: GritShip
 * loads the live page once and measures it. `phrases` comes from the autocomplete of a search
 * engine: what people type after a few words about the product. `site` comes from the live site
 * itself: the faults that GritShip finds in its robots file, its sitemap and a few of its pages.
 */
export type Subject =
  'advisories' | 'runs' | 'alerts' | 'issues' | 'mails' | 'speed' | 'phrases' | 'site';

/** Why a tool on this Mac gave no list of something that GritShip looks up. */
export type Unanswered =
  /** The repo has no lockfile that GritShip knows. */
  | 'lockfile'
  /** The tool to ask was not found on this Mac. Without a name, node or npm is missing. */
  | 'tools'
  /** The tool ended before it asked the package registry, as it does when it cannot read the lockfile. */
  | 'broken'
  /** The tool has no sign-in to the service. */
  | 'signin'
  /** The sign-in of the tool may not read this, or the service says that it is not there. */
  | 'access'
  /** The repo has this switched off. */
  | 'off'
  /** The package registry, or the service, could not be reached. */
  | 'offline'
  /** No answer came in time. */
  | 'late'
  /** The tool asked the registry, and ended without a list. */
  | 'refused'
  /** What the tool printed is no list that GritShip can read. */
  | 'unreadable'
  /** Anything else. */
  | 'failed';

/** Why an agent got no list. GritShip reads the inbox without a tool, so mail has its own reasons. */
export type Unlisted = Unanswered | Unfetched;

/**
 * What a look-up before a run gave. `got` counts the entries in the request of the agent, and
 * `more` the ones that did not fit. `tool` is the one that was asked, or null when there was
 * none to ask. Mail needs none: GritShip reads it itself.
 */
export type Listed =
  { ok: true; got: number; more: number } | { ok: false; why: Unlisted; tool: string | null };

/** The numbers of one load of the live page that the record of a run keeps: the ones that the screen names. */
export type Loaded = Pick<Load, 'largestPaint' | 'loaded' | 'requests' | 'bytes'>;

/**
 * What the measuring of the live page before a run gave. `none` is a reason that only a run has:
 * GritShip knows no live page of the project.
 */
export type Measured =
  { ok: true; load: Loaded } | { ok: false; why: 'none' } | Extract<Speed, { ok: false }>;

/** What was looked up for a run, each thing under its own name. One that nobody looked up is not there. */
export type Records = Partial<Record<Exclude<Subject, 'speed'>, Listed>> & { speed?: Measured };

/** How a run of Radar ended. `at` is when, as an ISO date. */
export type Ran =
  | ({
      ok: true;
      at: string;
      by: EngineName;
      added: number;
      summary: string;
    } & Records)
  | { ok: false; at: string; why: Unrun; detail: string | null };

/** The numbers that hold for a board, so that the screen can say them. */
export interface Limits {
  /** The open tasks that a board takes. No run begins while it holds this many. */
  open: number;
  /** The tasks that one run may add at most. */
  run: number;
}

/** The board of a project as it is now. */
export interface Board {
  /** Decisions in Helm chats, oldest first. */
  features?: FeatureDecision[];
  /** Open and closed, in the order added, the oldest first. */
  tasks: Task[];
  /** How the last run ended, or why it did not start. Null when Radar never ran. */
  last: Ran | null;
  /** True while Radar runs. */
  running: boolean;
  /** When the run began that goes on, as an ISO date. Not there while none does. */
  since?: string;
  /** How many tasks the next run may add. 0 when the board holds as many open tasks as it takes. */
  room: number;
  limits: Limits;
}

/** Why a change of the owner was not made. */
export type Unchanged =
  /** No project has this name. */
  | 'unknown'
  /** The file of the board cannot be read. It is never written over. */
  | 'unreadable'
  /** No task has this number. */
  | 'gone'
  /** A comment or a title without words. */
  | 'empty'
  /** The task has as many comments as it takes. `detail` is that number. */
  | 'many'
  /** Anything else. `detail` holds the reason. */
  | 'failed';

/** What a change of the owner did: the board after it, or why it was not made. */
export type Changed =
  { ok: true; board: Board } | { ok: false; why: Unchanged; detail: string | null };
