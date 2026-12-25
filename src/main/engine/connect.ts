// Which AI tools on this Mac can be given jobs. The app asks each tool about itself. It never
// reads a sign-in, and it keeps none of what a tool says about the account.
import fs from 'node:fs';
import os from 'node:os';
import type { AgyState, AiState, ClaudeState, Models } from '../../shared/ai';
import { agyBin, agyState as agyStateDir, proven, tested } from './agy';
import { isRecord } from './ask';
import { claudeBin } from './claude';
import { exec, type ExecResult } from './exec';

/** A tool that takes longer than this to answer a question about itself gets no answer. */
const QUICK = 20_000;

/** The newest flags that a job needs. A Claude Code without them cannot run one. */
const NEEDED = ['--restricted', '--permission-prompts'];

/** A question to a tool about itself, asked outside any project so that no project's settings play a part. */
const question = (bin: string, args: string[], unset: string[] = []) =>
  exec(bin, args, { cwd: os.tmpdir(), soft: true, timeout: QUICK, unset });

const versionIn = (text: string) => text.match(/\d+\.\d+\.\d+[\w.-]*/)?.[0] ?? 'unknown';

/** The tool's last line, short, and without an address: the page has no use for the account. */
function said({ out, err }: ExecResult): string | null {
  const line = (err.trim() || out.trim()).split('\n').at(-1)?.trim() ?? '';
  return line.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]').slice(0, 200) || null;
}

/** Claude Code: installed, new enough, and signed in. */
export async function claudeState(bin = claudeBin): Promise<ClaudeState> {
  if (!fs.existsSync(bin)) {
    return { version: null, current: false, signedIn: null, plan: null, said: null, ready: false };
  }
  const [version, help, auth] = await Promise.all([
    question(bin, ['--version']),
    question(bin, ['--help']),
    // Asked the way a job is started, so the answer is about the plan and not about a key.
    question(bin, ['auth', 'status', '--json'], ['ANTHROPIC_API_KEY']),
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
  const signedIn = typeof loggedIn === 'boolean' ? loggedIn : null;
  return {
    version: versionIn(version.out),
    current,
    signedIn,
    plan: signedIn && typeof plan === 'string' && plan ? plan : null,
    said: signedIn === null ? said(auth) : null,
    ready: current && signedIn === true,
  };
}

/** agy: installed, signed in, and this version has kept to its limits in the test. */
export async function agyState(bin = agyBin, state = agyStateDir): Promise<AgyState> {
  if (!fs.existsSync(bin)) {
    return {
      version: null,
      signedIn: null,
      said: null,
      limits: null,
      limitsWhy: null,
      ready: false,
    };
  }
  const [version, usage] = await Promise.all([
    question(bin, ['--version']),
    question(bin, ['usage'], ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'ANTHROPIC_API_KEY']),
  ]);
  // agy has no command that only says "signed in". Its quota list is the proof: an account
  // that is signed in gets lines with a share that is left.
  const signedIn =
    usage.code === 0 && /\d+%/.test(usage.out)
      ? true
      : /not (?:logged|signed) in|log ?in|sign ?in|authenticat/i.test(usage.out + usage.err)
        ? false
        : null;
  const limits = tested(state, bin);
  return {
    version: versionIn(version.out),
    signedIn,
    said: signedIn === true ? null : said(usage),
    limits: limits ? limits.ok : null,
    limitsWhy: limits?.why ?? null,
    ready: signedIn === true && limits?.ok === true,
  };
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

export async function aiState(
  bins = { claude: claudeBin, agy: agyBin },
  state = agyStateDir,
): Promise<AiState> {
  const [claude, agy] = await Promise.all([claudeState(bins.claude), agyState(bins.agy, state)]);
  return { claude, agy, models: modelsFor(claude.ready, agy.ready) };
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
