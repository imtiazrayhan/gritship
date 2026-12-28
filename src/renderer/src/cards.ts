// What the screen of the AI tools says about each tool. Words only, so they can be tested
// without a window.
import type { AgyState, AiState, ClaudeState, CodexState, Models, Week } from '../../shared/ai';
import { replyModel } from '../../shared/mail';
import { weekly } from './planning';

export interface Row {
  label: string;
  value: string;
  ok: boolean;
}

export interface Card {
  name: string;
  about: string;
  rows: Row[];
  ready: boolean;
  /** What the user has to do next. Null when the tool is ready. */
  todo: string | null;
  /** A command for Terminal that does it. */
  command: string | null;
  /** True when the next step is the limits test, which the app runs itself. */
  test: boolean;
}

const quoted = (said: string | null) => (said ? `: "${said}"` : '');

function signedInRow(signedIn: boolean | null, plan: string | null = null): Row {
  if (signedIn === null) return { label: 'Signed in', value: 'No clear answer', ok: false };
  if (!signedIn) return { label: 'Signed in', value: 'No', ok: false };
  return { label: 'Signed in', value: plan ? `Yes, on the ${plan} plan` : 'Yes', ok: true };
}

/**
 * How much of the weekly limit of a plan is used. The limit starts again within seven days, so
 * the day of the week and the time say when. `from` says where a number that is not of this
 * moment is from. `zone` is the time zone of the time: the Mac's own without it.
 */
function weekRow(week: Week, zone?: string, from = ''): Row {
  const resets = week.resets ? `, resets ${weekly(week.resets, zone)}` : '';
  return {
    label: 'Weekly limit',
    value: `${week.used}% used${from}${resets}`,
    // A limit that is used up stops the jobs of this tool until it starts again.
    ok: week.used < 100,
  };
}

export function claudeCard(state: ClaudeState, zone?: string): Card {
  const card: Card = {
    name: 'Claude Code',
    about: 'Anthropic’s tool for code and web research.',
    rows: [],
    ready: state.ready,
    todo: null,
    command: null,
    test: false,
  };
  if (state.version === null) {
    card.rows.push({ label: 'Installed', value: 'No', ok: false });
    card.todo = 'Install Claude Code from claude.com/claude-code. Then check again.';
    return card;
  }
  card.rows.push({ label: 'Installed', value: `Version ${state.version}`, ok: state.current });
  card.rows.push(signedInRow(state.signedIn, state.plan));
  // Claude Code says it with a job alone, so the number is as old as its last job.
  if (state.week) card.rows.push(weekRow(state.week, zone, ' at its last job'));
  if (!state.current) {
    card.todo =
      'This version cannot run a job in restricted mode. Update Claude Code, then check again.';
    card.command = 'claude update';
  } else if (state.signedIn !== true) {
    card.todo =
      state.signedIn === false
        ? 'Sign in with your Claude plan in Terminal. Then check again.'
        : `Claude Code did not say whether you are signed in${quoted(state.said)}. Check again. If the answer stays the same, sign in in Terminal.`;
    card.command = 'claude auth login';
  }
  return card;
}

export function agyCard(state: AgyState, zone?: string): Card {
  const card: Card = {
    name: 'Antigravity (agy)',
    about: 'Runs Google’s Gemini for repo work. Web research requires Claude Code.',
    rows: [],
    ready: state.ready,
    todo: null,
    command: null,
    test: false,
  };
  if (state.version === null) {
    card.rows.push({ label: 'Installed', value: 'No', ok: false });
    card.todo = 'Install Antigravity, the tool of Google. Then check again.';
    return card;
  }
  card.rows.push({ label: 'Installed', value: `Version ${state.version}`, ok: true });
  card.rows.push(signedInRow(state.signedIn));
  const limits =
    state.limits === true ? 'Passed' : state.limits === false ? 'Failed' : 'Not run yet';
  card.rows.push({ label: 'Limits test', value: limits, ok: state.limits === true });
  if (state.week) card.rows.push(weekRow(state.week, zone));
  if (state.signedIn !== true) {
    card.todo =
      state.signedIn === false
        ? 'Sign in with your Google AI plan in Terminal. Then check again.'
        : `agy did not say whether you are signed in${quoted(state.said)}. Check again. If the answer stays the same, sign in in Terminal.`;
    card.command = 'agy login';
  } else if (state.limits === false) {
    card.todo = `This agy version broke a limit in the test: ${state.limitsWhy ?? 'no reason was kept'}. It gets no jobs. The next agy version is tested again.`;
  } else if (state.limits === null) {
    card.todo = state.limitsWhy
      ? `The test could not run: ${state.limitsWhy}. You can run it again.`
      : 'One step is left: a test that this agy version stays inside the folder of a job. It gives agy six small jobs on your Google plan.';
    card.test = true;
  }
  return card;
}

export function codexCard(state: CodexState): Card {
  const card: Card = {
    name: 'Codex CLI',
    about: 'Use your ChatGPT plan for project work. Jobs can send code and task details to OpenAI.',
    rows: [],
    ready: state.ready,
    todo: null,
    command: null,
    test: false,
  };
  if (state.version === null) {
    card.rows.push({ label: 'Installed', value: 'No', ok: false });
    card.todo = 'Install the OpenAI Codex CLI with Node.js and npm, then check again.';
    card.command = 'npm install -g @openai/codex';
  } else {
    card.rows.push({ label: 'Installed', value: 'Version ' + state.version, ok: state.current });
    card.rows.push({ ...signedInRow(state.signedIn, state.plan), label: 'ChatGPT sign-in' });
    if (state.week) card.rows.push(weekRow(state.week));
    if (!state.current) {
      card.todo = 'Update Codex CLI to run restricted jobs, then check again.';
      card.command = 'codex update';
    } else if (!state.node) {
      card.todo = 'Install Node.js for the file tools, then restart GritShip.';
    } else if (!state.signedIn) {
      card.todo =
        'Run this command in Terminal, choose Sign in with ChatGPT, then check again. GritShip cannot use an API key.';
      card.command = 'codex login';
    } else {
      card.todo = state.enabled
        ? 'Codex is available for repository jobs. Turning it off leaves running jobs alone.'
        : 'Turn on Codex for repository jobs across all projects, including autopilot.';
    }
  }
  return card;
}

/** What the screen says below the tools, and whether the user may go on. */
export function outlook({ claude, agy, codex, models }: AiState): {
  canContinue: boolean;
  note: string;
} {
  if (codex?.ready || (claude.ready && agy.ready)) {
    const first = models?.board[0];
    const tool = first?.startsWith('claude-')
      ? 'Claude Code'
      : first?.startsWith('gemini-') || !codex?.ready
        ? 'Gemini'
        : 'Codex';
    const web = claude.ready ? 'Claude Code handles web jobs.' : 'Web jobs wait for Claude Code.';
    const review =
      claude.ready && agy.ready && !codex?.ready && tool === 'Gemini'
        ? ' Code review goes to Claude Code first.'
        : [claude, agy, codex].filter((one) => one?.ready).length > 1
          ? ' A different tool gets first choice for review.'
          : '';
    return { canContinue: true, note: tool + ' goes first for repository work. ' + web + review };
  }
  if (claude.ready) {
    return {
      canContinue: true,
      note: 'Claude Code does all the work. Connect agy as well to spare your Claude plan.',
    };
  }
  if (agy.ready) {
    return {
      canContinue: true,
      note: 'agy cannot read the web when it runs by itself. Jobs that need the web, such as a run of Signal, wait until Claude Code is connected.',
    };
  }
  return { canContinue: false, note: 'Connect one tool to go on.' };
}

/** Said under the title: whose tools these are, and what GritShip does not see. */
export const LEAD = 'GritShip runs tools on this Mac on your own plan. It never sees your sign-in.';

/** The model that each kind of work goes to first, and the ones that take over when it cannot. */
export function turns(models: Models): { work: string; first: string; then: string }[] {
  const label = (model: string) => (model === 'codex' ? 'Codex (default)' : model);
  const line = (work: string, [first = '', ...rest]: string[]) => ({
    work,
    first: label(first),
    then: rest.map(label).join(', then '),
  });
  return [
    ...(models.quick
      ? [
          line('Search phrases', models.quick),
          line('Mailbox replies', [replyModel(models) ?? 'Unavailable']),
        ]
      : []),
    line('Finding work', models.board),
    ...(models.quick ? [line('Content drafts', models.draft ?? models.board)] : []),
    line('Writing changes', models.coder),
    line('Code review', models.reviewer),
  ];
}
