// What is not in place on this Mac for the work in the repos of the user. Without this look each
// of these comes out in the middle of a task: a push that fails, or checks that did not run. It
// only looks and changes nothing. What it says holds no address, no account and no path. What the
// AI tools need is in connect.ts.
import fs from 'node:fs';
import path from 'node:path';
import type { Finding } from '../shared/doctor';
import { installer, managerOf, plan, tools, type Manager } from './engine/check';
import { free, full } from './engine/disk';
import { exec, PLACES } from './engine/exec';
import { list, projectsRoot } from './engine/project';
import { find, START } from './engine/pull';

const QUICK = 20_000;

/** Two of the managers go by one name, and the package that brings each is another one. */
const PACKAGE: Record<Exclude<Manager, 'npm'>, string> = {
  pnpm: 'pnpm',
  'yarn 1': 'yarn',
  'yarn 2 or later': '@yarnpkg/cli-dist',
  bun: 'bun',
};

/** Where the programs are that a look starts, and how much is free. Tests put their own here. */
export interface Mac {
  dirs: string[];
  /** What says where the tools of Apple for developers are. */
  xcode: string;
  /** The bytes that are free. null when nobody can say it. */
  free: () => Promise<number | null>;
}

const mac = (): Mac => ({
  dirs: [...(process.env['PATH'] ?? '').split(':'), ...PLACES],
  xcode: '/usr/bin/xcode-select',
  free,
});

const ask = (bin: string, args: string[]) => exec(bin, args, { ...START, timeout: QUICK });

async function aboutGit({ dirs, xcode }: Mac): Promise<Finding[]> {
  const bin = find(dirs, 'git');
  // Every Mac has a file /usr/bin/git. Without the tools of Apple it only opens a window that
  // offers to install them, so it is not asked before those are there.
  if (!bin || (bin === '/usr/bin/git' && (await ask(xcode, ['-p'])).code !== 0)) {
    return [
      {
        text: 'GritShip found no git on this Mac. No agent can work in a repo without it. This command has macOS install it.',
        commands: ['xcode-select --install'],
      },
    ];
  }
  const wanted = [
    { word: 'name', example: 'Your Name' },
    { word: 'email', example: 'you@example.com' },
  ];
  const set = await Promise.all(
    wanted.map(({ word }) => ask(bin, ['config', '--get', `user.${word}`])),
  );
  // git ends with 1 for a setting that is not there, and with another number for a fault.
  const missing = wanted.filter(
    (_, at) => set[at]?.code === 1 || (set[at]?.code === 0 && !set[at].out.trim()),
  );
  if (!missing.length) return [];
  return [
    {
      text: `git has ${missing.map(({ word }) => `no ${word}`).join(' and ')} to put on a commit, and GritShip pushes no change without a name and an email. Put your own in the place of the example.`,
      commands: missing.map(({ word, example }) => `git config --global user.${word} "${example}"`),
    },
  ];
}

async function aboutGh({ dirs }: Mac, strict = false): Promise<Finding[]> {
  const bin = find(dirs);
  const none = 'GritShip makes no pull request for the changes that it pushes';
  if (!bin) {
    return [
      {
        text: `GritShip found no gh, the command-line tool of GitHub, on this Mac. Without it ${none}. Install it from cli.github.com.`,
        commands: [],
      },
    ];
  }
  const { code, out, err } = await ask(bin, ['auth', 'status', '--hostname', 'github.com']);
  if (strict && code !== 0)
    return [
      {
        text: 'Verify GitHub CLI access on this Mac before starting.',
        commands: ['gh auth status'],
      },
    ];
  // gh also ends with 1 when it cannot reach GitHub. That says nothing about the sign-in.
  return code !== 0 && /not logged in|token in .* is invalid/i.test(out + err)
    ? [
        {
          text: `gh, the command-line tool of GitHub, has no sign-in on this Mac that works. Without it ${none}.`,
          commands: ['gh auth login'],
        },
      ]
    : [];
}

/** What the checks of the projects need to install packages with. */
function aboutPackages(clones: readonly string[], { dirs }: Mac): Finding[] {
  const wanted = new Set(
    clones.filter((clone) => fs.existsSync(path.join(clone, 'package.json'))).map(managerOf),
  );
  if (!wanted.size) return [];
  const found = tools(dirs);
  const checks = 'GritShip cannot run the checks of your project';
  if (!found) {
    return [
      {
        text: `GritShip found no Node.js with npm on this Mac. Without it ${checks}. Install it from nodejs.org.`,
        commands: [],
      },
    ];
  }
  return [...wanted].flatMap((name) =>
    !name || name === 'npm' || installer(name, found.node, dirs)
      ? []
      : [
          {
            text: `GritShip found no ${name} on this Mac. Without it ${checks}, which installs its packages with it.`,
            commands: [`npm install --global ${PACKAGE[name]}`],
          },
        ],
  );
}

export async function beforeOne(clone: string, on = mac()): Promise<string | null> {
  const checks = plan(clone, ['test'], true);
  if (!checks.ok)
    return checks.why === 'none'
      ? 'No supported test command was found. Add a test script before trying a fix.'
      : 'Check your package manager and lockfile before trying a fix.';
  const [git] = await aboutGit(on);
  if (git) return [git.text, ...git.commands].join('\n');
  const issues = [...aboutPackages([clone], on), ...(await aboutGh(on, true))];
  return issues[0]?.text ?? null;
}

/** All that is missing. Only the space on the disk counts for somebody who has no repo here. */
export async function look(root = projectsRoot, on = mac()): Promise<Finding[]> {
  const clones = list(root).flatMap(({ name, repo }) =>
    repo ? [path.join(root, name, 'repo')] : [],
  );
  const [git, gh, tight] = await Promise.all([
    clones.length ? aboutGit(on) : [],
    clones.length ? aboutGh(on) : [],
    full(on.free),
  ]);
  const space = tight
    ? [
        {
          text: 'Less than 2 GB is free on this Mac. A clone of a repo or the packages of one check can need more, so GritShip begins neither until more is free.',
          commands: [],
        },
      ]
    : [];
  return [...git, ...gh, ...aboutPackages(clones, on), ...space];
}
