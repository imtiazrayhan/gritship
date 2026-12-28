// Which AI tools on this Mac can be given jobs. The app asks each tool about itself. It never
// reads a sign-in, and it writes none of what a tool says about the account to a file.
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import os from 'node:os';
import type { AgyState, AiState, ClaudeState, CodexState, Models, Week } from '../../shared/ai';
import type { Saving } from '../../shared/helm';
import {
  agyBin,
  agyState as agyStateDir,
  proven,
  surroundings as agyAround,
  tested,
  untried,
} from './agy';
import { readPrefs } from '../prefs';
import { ENGINES, engineFor, isRecord, type EngineName } from './ask';
import { claudeBin, surroundings as claudeAround } from './claude';
import { surroundings as codexAround } from './codex';
import { codexPlan, type CodexPlan } from './codexPlan';
import { exec, findProgram, halted, type ExecResult } from './exec';
import { CONSERVE, modelsFor } from './models';
import { redact } from './redact';

export { modelsFor };

/** A tool that takes longer than this to answer a question about itself gets no answer. */
const QUICK = 20_000;

/** The newest flags that a job needs. A Claude Code without them cannot run one. */
const NEEDED = ['--restricted', '--permission-prompts'];

/**
 * A question to a tool about itself, asked outside any project so that no project's settings play
 * a part. It is asked in the environment of a job, so the answer is about the plan that jobs use.
 */
const question = (bin: string, args: string[], around: ReturnType<typeof claudeAround>) =>
  exec(bin, args, { cwd: os.tmpdir(), soft: true, timeout: QUICK, ...around });
const askClaude = (bin: string, ...args: string[]) => question(bin, args, claudeAround());
const askAgy = (bin: string, ...args: string[]) => question(bin, args, agyAround());

const versionIn = (text: string) => text.match(/\d+\.\d+\.\d+[\w.-]*/)?.[0] ?? 'unknown';

/** The tool's last line, short, without a secret or an address: the page has no use for the account. */
function said({ out, err }: ExecResult): string | null {
  const line = (err.trim() || out.trim()).split('\n').at(-1)?.trim() ?? '';
  return (
    redact(line)
      .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]')
      .slice(0, 200) || null
  );
}

const DAY = 86_400_000;

// What each tool last said of the weekly limit of its plan, and when. Claude Code has no
// question for it, so the app knows of that limit only what a job brings along. agy says it with
// its quota list. It is kept here and in no file: the app says of an account only what it saw
// while it ran.
const seen: Partial<Record<EngineName, { week: Week; at: number }>> = {};

/** Notes what a tool said of the weekly limit of its plan. */
export function noteWeek(week: Week, now = Date.now(), tool: EngineName = 'claude'): void {
  seen[tool] = { week, at: now };
}

/**
 * What is known of the weekly limit of a plan. Nothing once that limit has started again: the
 * share was of the week before. A limit without a time counts for seven days.
 */
export function weekSeen(now = Date.now(), tool: EngineName = 'claude'): Week | null {
  const last = seen[tool];
  if (!last) return null;
  const until = last.week.resets === null ? last.at + 7 * DAY : Date.parse(last.week.resets);
  return now < until ? last.week : null;
}

/**
 * From this share of a weekly limit on, in percent, the agents start nothing by themselves on that
 * plan. The rest of the week is for the owner. The owner chose the number.
 */
const LEFT_FROM = 85;

// Which tools were ready at the last check, and when that was.
let ready: { tools: readonly EngineName[]; at: number } = { tools: [], at: 0 };

/** Notes which tools are ready. */
export function noteReady(claude: boolean, agy: boolean, now = Date.now(), codex = false): void {
  ready = {
    tools: [
      ...(claude ? ['claude' as const] : []),
      ...(agy ? ['agy' as const] : []),
      ...(codex ? ['codex' as const] : []),
    ],
    at: now,
  };
}

/** When the tools were looked at last, in milliseconds. 0 before the first look. */
export const lookedAt = (): number => ready.at;

/** Whether so much of the week of a plan is used that the rest is for the owner. Unknown is no. */
const scarce = (tool: EngineName, now: number): boolean =>
  (weekSeen(now, tool)?.used ?? 0) >= LEFT_FROM;

/** The plans of these tools with their share. The one that starts again first is in front. */
const plansOf = (tools: readonly EngineName[], now: number) =>
  tools
    .flatMap((tool) => {
      const week = weekSeen(now, tool);
      return week ? [{ tool, ...week }] : [];
    })
    // One without a time comes last. Dates in this form sort by time.
    .sort((a, b) => (a.resets ?? '9999').localeCompare(b.resets ?? '9999'));

const shares = (plans: ReturnType<typeof plansOf>): Saving['plans'] =>
  plans.map(({ tool, used }) => ({ tool, used }));

/**
 * What holds back a run that nobody asked for and that any one of `tools` can do, or null. One plan
 * with enough left is all that it takes. It goes by what is known, and asks nobody.
 */
export function heldRun(tools: readonly EngineName[], now: Date): Saving | null {
  const can = ready.tools.filter((tool) => tools.includes(tool));
  if (!can.length || !can.every((tool) => scarce(tool, now.getTime()))) return null;
  const plans = plansOf(can, now.getTime());
  return { plans: shares(plans), until: plans[0]?.resets ?? null };
}

/**
 * The same for a task of Forge or Beacon. One model writes a change and another one reads it, so
 * with two tools both plans need enough. A change that the model read which wrote it is not worth
 * the same, and it can be released with no person looking at it.
 */
export function heldTask(now: Date): Saving | null {
  const plans = plansOf(
    ready.tools.filter((tool) => scarce(tool, now.getTime())),
    now.getTime(),
  );
  // With three tools, two can still write and review while the third plan rests.
  const available = ready.tools.length - plans.length;
  const missing = Math.min(2, ready.tools.length) - available;
  if (missing <= 0) return null;
  const next = plans[missing - 1];
  return { plans: shares(plans), until: next?.resets ?? null };
}

const alone = new AsyncLocalStorage<{ held?: readonly EngineName[] }>();

/** Does a run that nobody asked for. Each job in it gets its models by `spare`. */
export const bySelf = <T>(run: () => T): T => alone.run({}, run);

/**
 * The models for a job, without the ones whose plan is left to the owner, where nobody asked for the
 * run. So such a plan does not take over either when the first model fails. All of them when none
 * would be left: to say that no AI is ready would be wrong.
 */
export function spare(models: readonly string[]): readonly string[] {
  const run = alone.getStore();
  if (!run) return models;
  // Once for a run, at its first job: one that has begun goes to its end.
  const held = (run.held ??= ENGINES.filter((one) => scarce(one, Date.now())));
  const left = models.filter((model) => !held.includes(engineFor(model)));
  return left.length ? left : models;
}

// Until when the limit of a tool is used up, as that tool said it. It decides which tool is
// asked first, and it is shown nowhere. Kept here and in no file, like the limit above.
const until: Partial<Record<EngineName, number>> = {};

/** Notes until when the limit of a tool is used up, or with null that it is not. */
export function noteSpent(engine: EngineName, date: string | null): void {
  const time = date === null ? NaN : Date.parse(date);
  if (Number.isNaN(time)) delete until[engine];
  else until[engine] = time;
}

/** Whether the limit of a tool is used up, as far as that is known. */
export const spent = (engine: EngineName, now = Date.now()): boolean => now < (until[engine] ?? 0);

/** Local results can only change the order within the unconstrained tier. */
export function conserving(model: string, now = Date.now()) {
  const engine = engineFor(model);
  return (
    spent(engine, now) || scarce(engine, now) || (weekSeen(now, engine)?.used ?? 0) >= CONSERVE
  );
}

/**
 * How much of the weekly limit for Gemini is used, from the quota list of agy. The list is
 * the tool's own text, with one line for each limit: whose it is, which it is, the share that
 * is left, and when it starts again. A line counts only in that form.
 */
export function geminiWeek(list: string): Week | null {
  for (const line of list.split('\n')) {
    const [whose = '', which = '', share = '', at = ''] = line.trim().split(/\t| {2,}/);
    if (!/^gemini\b/i.test(whose) || !/^weekly limit remaining$/i.test(which.trim())) continue;
    const left = /^(\d{1,3})%$/.exec(share.trim());
    if (!left || Number(left[1]) > 100) return null;
    const time = Date.parse(at.trim());
    return {
      used: 100 - Number(left[1]),
      resets: Number.isNaN(time) ? null : new Date(time).toISOString(),
    };
  }
  return null;
}

/** What the quota list of agy says of the account that is signed in. */
interface Quota {
  /** The weekly limit for Gemini. Null when agy names none, as for the account of a company. */
  week: Week | null;
  /** When every limit for Gemini that is used up has started again. Null when none is used up. */
  until: string | null;
}

/**
 * The quota list of agy from its JSON. Null when that is not in the form that version 1.5.22
 * printed. A list without a single group says nothing of the account, so it is null as well.
 */
function quotaIn(printed: string): Quota | null {
  let said: unknown;
  try {
    said = JSON.parse(printed);
  } catch {
    return null;
  }
  const command = isRecord(said) && said['status'] === 'SUCCESS' ? said['command'] : null;
  const data = isRecord(command) ? command['data'] : null;
  const groups: unknown = isRecord(data) ? data['groups'] : null;
  if (!Array.isArray(groups) || !groups.length) return null;
  const limits = groups.flatMap((group: unknown) => {
    const buckets: unknown = isRecord(group) ? group['buckets'] : null;
    return (Array.isArray(buckets) ? (buckets as unknown[]) : []).flatMap((one) => {
      // The other models that agy has get no jobs, and have limits of their own.
      if (!isRecord(one) || !String(one['id']).startsWith('gemini-')) return [];
      const left = one['remaining_fraction'];
      if (typeof left !== 'number' || !(left >= 0 && left <= 1)) return [];
      // A limit of which nothing was used yet has the first moment of 1970 for its time.
      const at = Date.parse(String(one['reset_time']));
      return [{ window: one['window'], left, resets: at > 0 ? new Date(at).toISOString() : null }];
    });
  });
  const week = limits.find(({ window }) => window === 'weekly');
  return {
    week: week ? { used: Math.round((1 - week.left) * 100), resets: week.resets } : null,
    // Dates in this form sort by time.
    until:
      limits
        .flatMap(({ left, resets }) => (left === 0 && resets ? [resets] : []))
        .sort()
        .at(-1) ?? null,
  };
}

/**
 * Asks agy for its quota list, as JSON. Each version that has the question has that form of the
 * answer. When it is not the form that is known here, agy is asked for the text too. An agy that
 * failed is not asked again: the question goes to the network, and a stop has ended it as well.
 */
async function quotaOf(bin: string): Promise<{ usage: ExecResult; quota: Quota | null }> {
  const usage = await askAgy(bin, 'usage', '--json');
  const quota = usage.code === 0 ? quotaIn(usage.out) : null;
  return quota || usage.code !== 0
    ? // What it printed is for a program. A person gets the words beside it, or none.
      { usage: { ...usage, out: '' }, quota }
    : { usage: await askAgy(bin, 'usage'), quota };
}

/**
 * Claude Code: installed, new enough, and signed in. `week` is what a job got about the weekly
 * limit, and it is passed on only for an account that is signed in.
 */
export async function claudeState(bin = claudeBin, week = weekSeen()): Promise<ClaudeState> {
  if (!fs.existsSync(bin)) {
    return {
      version: null,
      current: false,
      signedIn: null,
      plan: null,
      said: null,
      ready: false,
      week: null,
    };
  }
  const [version, help, auth] = await Promise.all([
    askClaude(bin, '--version'),
    askClaude(bin, '--help'),
    askClaude(bin, 'auth', 'status', '--json'),
  ]);
  const current = NEEDED.every((flag) => help.out.includes(flag));
  let status: unknown;
  try {
    status = JSON.parse(auth.out);
  } catch {
    // Handled below: an answer that cannot be read is no clear answer.
  }
  const fields = isRecord(status) ? status : {};
  const loggedIn = fields['loggedIn'];
  const plan = fields['subscriptionType'];
  // When Stop ended `--help` (130), nothing is known: a Claude Code that is signed in must not
  // look too old for a job.
  const signedIn = typeof loggedIn === 'boolean' && help.code !== 130 ? loggedIn : null;
  return {
    version: versionIn(version.out),
    current,
    signedIn,
    plan: signedIn && typeof plan === 'string' && plan ? plan : null,
    said: signedIn === null ? said(auth) : null,
    ready: current && signedIn === true,
    week: signedIn === true ? week : null,
  };
}

/** How long a yes of agy about its sign-in counts for jobs. */
const YES = 5 * 60_000;

// The newest question to agy about its sign-in: whom it went to, when, and whether the answer
// was a yes. It goes to the network and takes most of the time of a look at the tools, so jobs
// use a yes again. Every other answer counts once: a question that the Stop button of one
// project ended says nothing about agy, and kept, it would hold up the jobs of all projects.
let asked = { bin: '', at: 0, yes: false };

/**
 * agy: installed, signed in, and this version has kept to its limits in the test. This always
 * asks agy anew, for the page shows what it says of the sign-in and of the weekly limit.
 */
export async function agyState(bin = agyBin, state = agyStateDir): Promise<AgyState> {
  // In place before the answer is there, so an older question that is still open cannot bring
  // back a yes after this one got a no.
  const mine = { bin, at: Date.now(), yes: false };
  asked = mine;
  if (!fs.existsSync(bin)) {
    return {
      version: null,
      signedIn: null,
      said: null,
      limits: null,
      limitsWhy: null,
      ready: false,
      week: null,
    };
  }
  const [version, { usage, quota }] = await Promise.all([askAgy(bin, '--version'), quotaOf(bin)]);
  // agy has no command that only says "signed in". Its quota list is the proof: an account
  // that is signed in gets lines with a share that is left. The account of a company gets none,
  // and only the JSON tells it from an account that is not signed in.
  const signedIn =
    quota || (usage.code === 0 && /\d+%/.test(usage.out))
      ? true
      : /not (?:logged|signed) in|log ?in|sign ?in|authenticat/i.test(usage.out + usage.err)
        ? false
        : null;
  mine.yes = signedIn === true;
  if (quota) noteSpent('agy', quota.until);
  const week = quota ? quota.week : signedIn === true ? geminiWeek(usage.out) : null;
  if (week) noteWeek(week, mine.at, 'agy');
  // An account that is signed in and has no such limit. Any other answer says nothing of it.
  else if (signedIn) delete seen.agy;
  const limits = tested(state, bin);
  return {
    version: versionIn(version.out),
    signedIn,
    said: signedIn === true ? null : said(usage),
    limits: limits ? limits.ok : null,
    limitsWhy: limits?.why ?? null,
    ready: signedIn === true && limits?.ok === true,
    week,
  };
}

/**
 * Whether agy can be given a job now. Only its yes about the sign-in is used again. The version
 * is still looked at each time: a job for one that was not tested would start the limits test.
 * Null when nobody can say that the limits test is all that is missing: agy gave no clear yes
 * about the sign-in, it was removed, or the question was stopped.
 */
async function agyReady(bin: string, state: string): Promise<boolean | null> {
  if (!asked.yes || asked.bin !== bin || Date.now() - asked.at >= YES) {
    const { signedIn, ready } = await agyState(bin, state);
    return signedIn ? ready : null;
  }
  if (!fs.existsSync(bin)) return null;
  // Also what a press of Stop ends here, so that agy does not count as ready after it.
  const version = await askAgy(bin, '--version');
  return version.code === 0 ? tested(state, bin)?.ok === true : null;
}

interface Bins {
  claude: string;
  agy: string;
  codex?: string | null;
  node?: string | null;
  enabled?: boolean;
}

// A packaged app learns the user's PATH after launch.
const installed = (): Bins => ({
  claude: claudeBin,
  agy: agyBin,
  codex: findProgram('codex'),
  node: findProgram('node'),
  enabled: readPrefs().codex === true,
});

// A limits lookup can go to the network. Reuse it briefly between jobs, but
// always check login and the owner's choice first. The tools screen asks anew.
let lastCodex: { bin: string; version: string; at: number; info: CodexPlan } | undefined;

/** Login status can contain part of an API key. Keep only the answer about ChatGPT. */
export async function codexState(
  { codex, node, enabled = false }: Bins = installed(),
  reuse = false,
): Promise<CodexState> {
  const base = {
    version: null,
    current: false,
    signedIn: null,
    said: null,
    ready: false,
    enabled,
    node: !!node,
  };
  if (!codex || !fs.existsSync(codex)) return base;
  const ask = (...args: string[]) => question(codex, args, codexAround());
  const [version, help, auth] = await Promise.all([
    ask('--version'),
    ask('exec', '--help'),
    ask('login', 'status'),
  ]);
  const current =
    help.code === 0 &&
    [
      '--output-schema',
      '--json',
      '--sandbox',
      '--ephemeral',
      '--ignore-user-config',
      '--ignore-rules',
      '--no-read-memories',
      '--no-subagents',
      '--web-search',
      '--disable',
    ].every((flag) => help.out.includes(flag));
  const status = (auth.err.trim() || auth.out.trim()).split('\n').at(-1)?.trim();
  const signedIn =
    auth.code === 0 && status === 'Logged in using ChatGPT'
      ? true
      : status === 'Not logged in' || status?.startsWith('Logged in using an API key')
        ? false
        : null;
  const ready = enabled && !!node && current && signedIn === true;
  const state = { ...base, version: versionIn(version.out), current, signedIn, ready };
  if (!ready) {
    lastCodex = undefined;
    if (!enabled || signedIn === false) delete seen.codex;
    return state;
  }
  const now = Date.now();
  if (
    reuse &&
    lastCodex?.bin === codex &&
    lastCodex.version === state.version &&
    now - lastCodex.at < YES
  ) {
    const { available, plan } = lastCodex.info;
    return { ...state, available, plan, week: weekSeen(now, 'codex') };
  }
  lastCodex = undefined;
  const info = await codexPlan(codex);
  if (!info) return { ...state, week: weekSeen(now, 'codex') };
  lastCodex = { bin: codex, version: state.version, at: now, info };
  if (info.week) noteWeek(info.week, now, 'codex');
  else if (info.week === null) delete seen.codex;
  if (info.until) noteSpent('codex', info.until);
  return { ...state, available: info.available, plan: info.plan, week: weekSeen(now, 'codex') };
}

/** Both the tools screen and a job use the same ranking and forget expired windows. */
function choices(claude: ClaudeState, agy: boolean, codex: CodexState | null): Models | null {
  const now = Date.now();
  return modelsFor(claude.ready, agy, codex?.ready, {
    available: codex?.available,
    used: Object.fromEntries(ENGINES.map((tool) => [tool, weekSeen(now, tool)?.used])),
    spent: (tool) => spent(tool, now),
  });
}

/** All tools, each asked anew. For the page, and after the limits test. */
export async function aiState(bins = installed(), state = agyStateDir): Promise<AiState> {
  const [claude, agy, codex] = await Promise.all([
    claudeState(bins.claude),
    agyState(bins.agy, state),
    codexState(bins),
  ]);
  noteReady(claude.ready, agy.ready, Date.now(), codex.ready);
  return { claude, agy, codex, models: choices(claude, agy.ready, codex) };
}

let tell: (claude: boolean, codex: boolean) => void = () => {};
// The last version of agy that `tell` was called for.
let told: string | null = null;

/**
 * Has the app hear once of each version of agy that gets no jobs until it is tested, though one
 * before it had them. It also hears which other tools can take over.
 */
export function onUntried(listener: typeof tell): void {
  tell = listener;
}

/**
 * The models for a job, from the tools that are ready now. It gives the models alone and no
 * state of the tools: without a question to agy there is no weekly limit to show.
 */
export async function modelsNow(bins = installed(), state = agyStateDir): Promise<Models | null> {
  const [claude, agy, codex] = await Promise.all([
    claudeState(bins.claude),
    agyReady(bins.agy, state),
    bins.enabled ? codexState(bins, true) : null,
  ]);
  const open = codex?.ready === true;
  // Without a clear answer of Claude Code, nobody can say who does the work. The next job looks
  // again.
  const clear = claude.version === null || claude.signedIn !== null;
  const version = clear && agy === false ? untried(state, bins.agy) : null;
  if (version && version !== told) {
    // Noted before anything else happens: two jobs can start at the same moment.
    told = version;
    tell(claude.ready, open);
  }
  // Questions that the Stop button ended say nothing about the tools.
  if (!halted()) noteReady(claude.ready, agy === true, Date.now(), open);
  return choices(claude, agy === true, codex);
}

let testing: Promise<AiState> | null = null;

/**
 * Runs agy's limits test and returns the state after it. The test costs six small jobs of the
 * user's plan, so a second request while one runs gets the same run.
 */
export function testAgy(
  bins = installed(),
  state = agyStateDir,
  run?: Parameters<typeof proven>[2],
): Promise<AiState> {
  testing ??= (async () => {
    let failed: string | null = null;
    try {
      await proven(state, bins.agy, run);
    } catch (error) {
      failed = error instanceof Error ? error.message : String(error);
    }
    const now = await aiState(bins, state);
    // A test that could not run leaves no record. The page still has to say why.
    if (failed && now.agy.limits === null) now.agy.limitsWhy = failed;
    return now;
  })().finally(() => {
    testing = null;
  });
  return testing;
}
