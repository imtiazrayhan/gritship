// The pull request for a change that GritShip pushed by itself. gh, the command-line tool of
// GitHub, makes it with the sign-in that it holds on this Mac, and GritShip never reads that
// sign-in. This is all that GritShip has gh write: it merges nothing, closes nothing and writes
// no comment. What gh reads for the agents is in github.ts. No AI is asked, and no AI can start
// gh.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Opened, Unopened } from '../../shared/board';
import { exec, PLACES, type ExecOptions } from './exec';
import { SSH } from './git';
import { short } from './profile';

/** The letters of a title and of a text that GritShip gives gh. GitHub takes 256 and 65,536. */
export const TITLE = 200;
export const BODY = 6000;

export const GH = 'gh';

/** How gh is started, whatever it is asked. */
export const START: ExecOptions = {
  // Outside any repo, so that no settings of one change what gh is asked about.
  cwd: os.tmpdir(),
  env: {
    ...SSH,
    // gh may be signed in to another host, and would take the name for a repo there.
    GH_HOST: 'github.com',
    GH_PROMPT_DISABLED: '1',
    GH_NO_UPDATE_NOTIFIER: '1',
    GH_TELEMETRY: 'false',
    NO_COLOR: '1',
  },
  // gh works with the sign-in that it holds, and GritShip hands it no other.
  unset: ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN'],
  soft: true,
  timeout: 60_000,
};

/** Finds gh, or another program: on the PATH of the app first, then in the usual places. */
export function find(
  dirs: readonly string[] = [...(process.env['PATH'] ?? '').split(':'), ...PLACES],
  name = GH,
): string | null {
  for (const dir of dirs) {
    if (!path.isAbsolute(dir)) continue;
    const file = path.join(dir, name);
    try {
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return file;
    } catch {
      // Not in this folder.
    }
  }
  return null;
}

/** What a pull request is made from. */
export interface Form {
  /** The branch of the change on GitHub. */
  head: string;
  /** The branch that it is for, or null when GitHub did not name the main one. gh asks for it then. */
  base: string | null;
  title: string;
  body: string;
}

/**
 * What gh said, without the addresses and the names of repos in it. A repo can be called
 * `saml-toolkit` or `disabled-list`, and its name says nothing about why gh failed.
 */
export const plain = (said: string): string =>
  said
    .split(/([\s'"()]+)/)
    .map((word) => (word.includes('/') ? '' : word))
    .join('');

/** True when GitHub takes no more requests for now. It says 403 for this too, and no other sign-in would help. */
export const limited = (said: string): boolean =>
  /HTTP 429|rate.?limit|abuse detection/i.test(plain(said));

/** Why there is no pull request, from how gh ended and from its own words. */
export function refusal(code: number, words: string): Exclude<Unopened, 'tool'> {
  if (limited(words)) return 'failed';
  const said = plain(words);
  // gh ends with 4 when it has no sign-in. To a sign-in that may not see a repo, GitHub says
  // that there is none.
  const closed =
    /gh auth login|HTTP 40[13]|resource not accessible|must be a collaborator|correct permissions|could not resolve to a repository|SAML/i;
  if (code === 4 || closed.test(said)) return 'access';
  const unreachable =
    /error connecting to|dial tcp|no such host|network is unreachable|no route to host|timed out|timeout|connection refused|connection reset|HTTP 50[234]/i;
  return code === 124 || unreachable.test(said) ? 'offline' : 'failed';
}

/** The number in the address of a pull request, when it is one of this repo. `name` is owner/repo. */
function numberIn(said: string, name: string): number | null {
  for (const row of said.split('\n')) {
    const at = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/([1-9]\d{0,8})$/.exec(row.trim());
    // GitHub does not tell capital letters apart in a name.
    if (at?.[1]?.toLowerCase() === name.toLowerCase()) return Number(at[2]);
  }
  return null;
}

const cut = (text: string, max: number) => {
  const letters = [...text];
  return letters.length > max ? `${letters.slice(0, max - 1).join('')}…` : text;
};

/**
 * The words of a task as GitHub may read them. Nobody reads them before the pull request is
 * made, and an AI wrote them. On GitHub a name after an @ sends that person a notice, a number
 * after a # ties the pull request to an issue, "closes #4" closes one, and an address leaves a
 * note on the page that it names. So each such mark gets a code span of its own. Whatever
 * stands before the mark, a backtick then follows it, and GitHub never reads the mark together
 * with what comes after it. Every letter stays there to read.
 */
export const inert = (words: string) =>
  words.replace(/@|#|:\/\/|www\.|GH-/gi, (mark) => `\`${mark}\``);

/**
 * Has gh make a pull request in a repo for a branch that is on GitHub. One that is open for the
 * branch already counts as made. What gh prints is text from outside: only the number is taken
 * from it, and only out of the address of a pull request of this repo.
 */
export async function open(repo: string, form: Form, bin = find()): Promise<Opened> {
  const at = () => new Date().toISOString();
  const not = (why: Unopened, detail: string | null = null): Opened => ({
    ok: false,
    at: at(),
    why,
    detail: detail ? short(detail) : null,
  });
  if (!bin) return not('tool');
  const name = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)$/.exec(repo)?.[1];
  if (!name) return not('failed', 'The project names no repo on GitHub.');
  try {
    const did = await exec(
      bin,
      [
        'pr',
        'create',
        '--repo',
        name,
        '--head',
        form.head,
        ...(form.base ? ['--base', form.base] : []),
        '--title',
        cut(inert(form.title), TITLE),
        '--body-file',
        '-',
      ],
      { ...START, input: inert(cut(form.body, BODY)) },
    );
    if (did.code === 0) {
      const number = numberIn(did.out, name);
      return number
        ? { ok: true, at: at(), number }
        : not('failed', 'gh named no pull request of this repo.');
    }
    // gh fails when a pull request for the branch is open already, and names that one.
    const there =
      did.err.includes(`for branch "${form.head}"`) && /already exists/i.test(did.err)
        ? numberIn(did.err, name)
        : null;
    if (there) return { ok: true, at: at(), number: there };
    const said = did.err.trim() || did.out.trim();
    return not(refusal(did.code, said), said.split('\n')[0]);
  } catch (error) {
    return not('failed', error instanceof Error ? error.message : String(error));
  }
}
