// What the screen of the AI tools says about each tool. Words only, so they can be tested
// without a window.
import type { AgyState, AiState, ClaudeState, Models } from '../../shared/ai';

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

export function claudeCard(state: ClaudeState): Card {
  const card: Card = {
    name: 'Claude Code',
    about: 'The tool of Anthropic. It can read the web.',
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

export function agyCard(state: AgyState): Card {
  const card: Card = {
    name: 'Antigravity (agy)',
    about: 'The tool of Google, for Gemini. It cannot read the web when it runs by itself.',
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

/** What the screen says below the two tools, and whether the user may go on. */
export function outlook({ claude, agy }: AiState): { canContinue: boolean; note: string } {
  if (claude.ready && agy.ready) {
    return {
      canContinue: true,
      note: 'Gemini goes first, to spare your Claude plan. Claude Code takes over when Gemini cannot do a job, and it does every job that reads the web.',
    };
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
export const LEAD =
  'The agents of GritShip work with an AI tool that is installed on this Mac, on your own plan. GritShip starts the tool. It never sees your sign-in.';

/** The model that each kind of work goes to first, and the ones that take over when it cannot. */
export function turns(models: Models): { work: string; first: string; then: string }[] {
  const line = (work: string, [first = '', ...rest]: string[]) => ({
    work,
    first,
    then: rest.join(', then '),
  });
  return [
    line('Finding work', models.board),
    line('Writing changes', models.coder),
    line('Second reading', models.reviewer),
  ];
}

/** The models of each kind of work, in the order tried. */
export function who(models: Models): { work: string; models: string }[] {
  return turns(models).map(({ work, first, then }) => ({
    work,
    models: then ? `${first}, then ${then}` : first,
  }));
}
