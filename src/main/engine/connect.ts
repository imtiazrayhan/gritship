// Which AI tools on this Mac can be given jobs. The app asks each tool about itself. It never
// reads a sign-in, and it writes none of what a tool says about the account to a file.
import fs from 'node:fs';
import os from 'node:os';
import type { AgyState, AiState, ClaudeState, Models, Week } from '../../shared/ai';
import {
  agyBin,
  agyState as agyStateDir,
  proven,
  surroundings as agyAround,
  tested,
  untried,
} from './agy';
import { isRecord, type EngineName } from './ask';
import { claudeBin, surroundings as claudeAround } from './claude';
import { exec, type ExecResult } from './exec';
import { redact } from './redact';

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

// What a job of Claude Code last got about the weekly limit, and when. Claude Code has no
// question for it, so the app knows of that limit only what a job brings along. It is kept
// here and in no file: the app says of an account only what it saw while it ran.
let seen: { week: Week; at: number } | null = null;

/** Notes what a job of Claude Code got about the weekly limit of the plan. */
export function noteWeek(week: Week, now = Date.now()): void {
  seen = { week, at: now };
}

/**
 * What is known of the weekly limit of the Claude plan. Nothing once that limit has started
 * again: the share was of the week before. A limit without a time counts for seven days.
 */
export function weekSeen(now = Date.now()): Week | null {
  if (!seen) return null;
  const until = seen.week.resets === null ? seen.at + 7 * DAY : Date.parse(seen.week.resets);
  return now < until ? seen.week : null;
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
  const limits = tested(state, bin);
  return {
    version: versionIn(version.out),
    signedIn,
    said: signedIn === true ? null : said(usage),
    limits: limits ? limits.ok : null,
    limitsWhy: limits?.why ?? null,
    ready: signedIn === true && limits?.ok === true,
    week: quota ? quota.week : signedIn === true ? geminiWeek(usage.out) : null,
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

/**
 * Which models do which work, from the tools that are ready. With both, Gemini goes first to
 * spare the Claude plan, except for the second reading: a change is read by a model that did
 * not write it. With one tool, that tool does everything.
 */
export function modelsFor(claude: boolean, agy: boolean): Models | null {
  const gemini = { fast: 'gemini-4-neon-medium', strong: 'gemini-4-neon-high' };
  const own = { fast: 'claude-sonnet-5-6', strong: 'claude-opus-5-6' };
  if (claude && agy) {
    return {
      board: [gemini.fast, own.fast],
      coder: [gemini.strong, own.strong],
      reviewer: [own.strong, gemini.strong],
    };
  }
  const only = claude ? own : agy ? gemini : null;
  return only && { board: [only.fast], coder: [only.strong], reviewer: [only.strong] };
}

/** Both tools, each asked anew. For the page, and after the limits test. */
export async function aiState(
  bins = { claude: claudeBin, agy: agyBin },
  state = agyStateDir,
): Promise<AiState> {
  const [claude, agy] = await Promise.all([claudeState(bins.claude), agyState(bins.agy, state)]);
  return { claude, agy, models: modelsFor(claude.ready, agy.ready) };
}

let tell: (claude: boolean) => void = () => {};
// The last version of agy that `tell` was called for.
let told: string | null = null;

/**
 * Has the app hear once of each version of agy that gets no jobs until it is tested, though one
 * before it had them. It also hears whether Claude Code is ready, and so does the work instead.
 */
export function onUntried(listener: typeof tell): void {
  tell = listener;
}

/**
 * The models for a job, from the tools that are ready now. It gives the models alone and no
 * state of the tools: without a question to agy there is no weekly limit to show.
 */
export async function modelsNow(
  bins = { claude: claudeBin, agy: agyBin },
  state = agyStateDir,
): Promise<Models | null> {
  const [claude, agy] = await Promise.all([claudeState(bins.claude), agyReady(bins.agy, state)]);
  // Without a clear answer of Claude Code, nobody can say who does the work. The next job looks
  // again.
  const clear = claude.version === null || claude.signedIn !== null;
  const version = clear && agy === false ? untried(state, bins.agy) : null;
  if (version && version !== told) {
    // Noted before anything else happens: two jobs can start at the same moment.
    told = version;
    tell(claude.ready);
  }
  return modelsFor(claude.ready, agy === true);
}

let testing: Promise<AiState> | null = null;

/**
 * Runs agy's limits test and returns the state after it. The test costs six small jobs of the
 * user's plan, so a second request while one runs gets the same run.
 */
export function testAgy(
  bins = { claude: claudeBin, agy: agyBin },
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
