// Plays the cases, and counts. `run.mjs` starts it for the developer, by hand. Nothing of the app
// uses it, and what it takes of the plan is not in the usage that the app shows.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Action } from '../src/shared/acting';
import type { Project } from '../src/shared/project';
import { agy, unfit } from '../src/main/engine/agy';
import { ask, engineFor, type EngineName, type Io, type Usage } from '../src/main/engine/ask';
import { claude } from '../src/main/engine/claude';
import { codex } from '../src/main/engine/codex';
import { modelsNow } from '../src/main/engine/connect';
import { skill } from '../src/main/engine/skill';
import { cases, type Case, type Files, type Stage } from './cases';

export { modelsNow };

/**
 * Where the products are written. It is no temporary folder, because agy may read in none, and it
 * lies outside the repo of GritShip, whose own rules would reach the model there.
 */
const HOME = path.join(os.homedir(), '.cache', 'gritship-evals');

/** The fewest and the most jobs of one case: two, and a third when the two do not agree. */
const LEAST = 2;
const MOST = 3;

/** The cases to play. Without names, all but the ones that are kept out of the everyday run. */
export function chosen(names: readonly string[], held = false): Case[] {
  const wrong = names.find((name) => !cases.some((one) => one.name === name));
  if (wrong !== undefined) {
    throw new Error(
      `No case is named ${wrong}. There are ${cases.map(({ name }) => name).join(', ')}.`,
    );
  }
  return cases.filter((one) => (names.length ? names.includes(one.name) : held || !one.held));
}

/** What the developer is told before any job starts. */
export const plan = (cases: readonly Case[]): string =>
  `${cases.map(({ name }) => name).join(', ')}: ${cases.length * LEAST} to ${cases.length * MOST} jobs of an AI tool, on your own plan.`;

export const dryRun = (cases: readonly Case[]) => ({
  version: 1,
  dryRun: true,
  cases: cases.map((one) => one.name),
  minimumJobs: cases.length * LEAST,
  maximumJobs: cases.length * MOST,
});

const PROFILE = {
  about: 'Menuwise turns the menu of a restaurant into a web page that guests can read on a phone.',
  audience: 'Owners of small restaurants.',
  stack: ['HTML', 'Node.js'],
  read: '2026-12-01T09:00:00.000Z',
  by: 'claude',
  corrected: false,
  agents: Object.fromEntries(
    ['board', 'coder', 'growth', 'outreach'].map((id) => [id, { fits: true, why: 'It fits.' }]),
  ),
};

/** The files of a folder, by their paths from there. */
function filesOf(dir: string): Files {
  const files: Record<string, string> = {};
  for (const one of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    const file = path.join(one.parentPath, one.name);
    if (one.isFile()) files[path.relative(dir, file)] = fs.readFileSync(file, 'utf8');
  }
  return files;
}

export interface How {
  /** The one model that does the job. A second one would hide that the first failed. */
  model: string;
  /** True to leave the guide out. A guide that changes nothing is not worth its place in each run. */
  bare?: boolean;
  engines?: Io['engines'];
  home?: string;
  onUsage?: (usage: Usage | null) => void;
  onStep?: (step: Action['does']) => void;
  onJob?: (guide?: string) => void;
}

/** Plays a case once in a folder of its own, and says what is wrong with what came of it. */
export async function play(one: Case, how: How): Promise<string[]> {
  const { model, bare = false, engines = { claude, agy, codex }, home = HOME, onUsage } = how;
  fs.mkdirSync(home, { recursive: true });
  const root = fs.mkdtempSync(path.join(home, `${one.name}-`));
  try {
    const project: Project = {
      name: 'menuwise',
      folder: root,
      repo: 'https://github.com/menuwise/menuwise',
      site: null,
    };
    const folder = path.join(root, project.name);
    const clone = path.join(folder, 'repo');
    for (const [file, held] of Object.entries(one.files)) {
      fs.mkdirSync(path.dirname(path.join(clone, file)), { recursive: true });
      fs.writeFileSync(path.join(clone, file), held);
    }
    const { repo, site } = project;
    fs.writeFileSync(path.join(folder, 'project.json'), JSON.stringify({ repo, site }));
    fs.writeFileSync(path.join(folder, 'profile.json'), JSON.stringify(PROFILE));
    const io: Io = {
      engines,
      unfit: (engine, job) => Promise.resolve(engine === 'agy' ? unfit(job) : null),
      down: {},
      log: () => {},
      onUsage: (_, usage) => onUsage?.(usage),
      onAction: (_, action) => how.onStep?.(action.does),
      skill: bare ? undefined : skill,
      lent: path.join(root, 'skills'),
    };
    const stage: Stage = {
      ...{ project, root, folder },
      ask: (job) => {
        if (job.tools?.some((tool) => !['Read', 'Glob', 'Grep', 'Edit', 'Write'].includes(tool)))
          throw new Error('An eval may only use the local fixture.');
        how.onJob?.(bare ? undefined : job.skill);
        return ask({ ...job, model, ...(job.tools?.length && { cwd: clone }) }, io);
      },
      now: () => filesOf(clone),
    };
    return await one.play(stage);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

export interface Outcome {
  right: boolean;
  /** What was wrong in each run. */
  runs: string[][];
}

/**
 * Plays a case twice, and once more when the two do not agree. One run says little: the same model
 * can do the same job right and then wrong. Three runs each time would cost a third more, and two
 * that agree would mostly say the same.
 */
export async function judge(run: () => Promise<string[]>): Promise<Outcome> {
  const runs = [await run(), await run()];
  const good = () => runs.filter((wrong) => !wrong.length).length;
  if (good() === 1) runs.push(await run());
  return { right: good() >= 2, runs };
}

type Result = 'right' | 'wrong' | 'unjudged';
interface Trial {
  outcome: Result;
  elapsedMs: number;
  jobs: number;
  retries: number;
  steps: Partial<Record<Action['does'], number>>;
  tokens: Usage | null;
  missingUsage: number;
}

/** Keep comparison records separate from model text, error messages and action targets. */
export async function evaluate(one: Case, how: How) {
  const trials: Trial[] = [];
  const guides = new Set<string>();
  const run = async () => {
    const began = performance.now();
    let attempts = 0;
    const trial: Trial = {
      outcome: 'unjudged',
      elapsedMs: 0,
      jobs: 0,
      retries: 0,
      steps: {},
      tokens: null,
      missingUsage: 0,
    };
    try {
      const problems = await play(one, {
        ...how,
        onJob: (guide) => {
          trial.jobs++;
          if (guide && skill(guide)) guides.add(guide);
          how.onJob?.(guide);
        },
        onStep: (step) => {
          if (['reads', 'edits', 'writes', 'searches', 'opens', 'asks'].includes(step))
            trial.steps[step] = (trial.steps[step] ?? 0) + 1;
          how.onStep?.(step);
        },
        onUsage: (usage) => {
          attempts++;
          const names = ['input', 'cached', 'output'] as const;
          if (!usage || names.some((k) => !Number.isSafeInteger(usage[k]) || usage[k] < 0))
            trial.missingUsage++;
          else {
            const tokens = (trial.tokens ??= { input: 0, cached: 0, output: 0 });
            for (const key of names) tokens[key] += usage[key];
          }
          how.onUsage?.(usage);
        },
      });
      trial.outcome = problems.length ? 'wrong' : 'right';
      return problems;
    } finally {
      trial.elapsedMs = Math.round(performance.now() - began);
      trial.retries = Math.max(0, attempts - trial.jobs);
      trials.push(trial);
    }
  };
  let judged: Outcome | undefined;
  let error: string | undefined;
  try {
    judged = await judge(run);
  } catch (failure) {
    error = failure instanceof Error ? failure.message : 'The tool did not answer.';
  }
  const outcome: Result = !judged ? 'unjudged' : judged.right ? 'right' : 'wrong';
  const stats = {
    name: one.name,
    role: one.models,
    model: /^[a-z0-9_.-]{1,96}$/i.test(how.model) ? how.model : 'unknown',
    guided: guides.size > 0,
    guides: [...guides],
    outcome,
    trials,
  };
  return { stats, judged, error };
}

/** The model that the app would take first for a case, among those of one tool when one is named. */
export const modelFor = (
  one: Case,
  models: Readonly<
    Record<'board' | 'coder', readonly string[]> & {
      quick?: readonly string[];
      draft?: readonly string[];
      reviewer?: readonly string[];
    }
  >,
  tool?: EngineName,
): string | null =>
  (models[one.models] ?? models.board).find((name) => !tool || engineFor(name) === tool) ?? null;
