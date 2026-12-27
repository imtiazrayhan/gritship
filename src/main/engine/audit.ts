// The known faults in the packages of a repo. Before a run of Radar, GritShip has the tool that
// the lockfile names ask the package registry which packages have a security advisory. Nothing
// is installed. The tool gets a copy of the files that name packages, and of no other file, and
// it runs shut in: it reaches the registry alone. What it prints is outside text. The titles in
// it were written by strangers.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Unlisted } from '../../shared/board';
import { isRecord } from './ask';
import { look, type Found, type Kind, type Look } from './board';
import {
  box,
  drop,
  auditGate,
  installer,
  LOCKFILES,
  managerOf,
  mute,
  plugged,
  shut,
  tools,
  YARN_REGISTRY,
  type Gate,
  type Installer,
  type Manager,
  type Shut,
  type Tools,
} from './check';
import { exec, type ExecResult } from './exec';
import { line } from './profile';

/** The advisories that Radar gets. */
export const GIVEN = 20;

/** How bad a fault is, the worst first, in the words of the registry. */
const SEVERITIES = ['critical', 'high', 'moderate', 'low', 'info'] as const;

/** One known fault in a package of the lockfile. Each field was checked and cut to size. */
export interface Advisory {
  name: string;
  /** The versions of the package that have the fault. */
  versions: string;
  severity: (typeof SEVERITIES)[number];
  title: string;
  /** The address of the advisory. */
  url: string;
  /**
   * The package whose update repairs the fault, and to which version. null when the tool names
   * none.
   */
  fix: { name: string; version: string } | null;
  /**
   * True when the product names the package itself, false when another package brings it. null
   * when the tool does not say.
   */
  direct: boolean | null;
}

/** The faults that a tool named, or why there is no list. `more` counts the ones that are not in it. */
export type Audit = Found<Advisory>;

/** The rule for a task that updates a package, wherever its fault was named. */
export const UPDATE =
  '- auto is false for an update of a package. It changes the lockfile, and a coder cannot write that file by hand.';

/** How the request of an agent speaks of the advisories. */
export const ADVISORIES: Kind<Advisory> = {
  name: 'advisories',
  holds: 'the known faults in the packages of the lockfile, the worst first',
  seek: 'A package with a known security fault that matters for this product.',
  rules: [
    '- File a task for an advisory only where its fault matters for this product. Look at how the product uses the package before you decide.',
    '- One update of a package is one task, also when it closes several advisories. Name the package in the title. In the evidence, name the package and the address of each advisory that the update closes.',
    '- File nothing for an advisory that an open task on the board already covers.',
    UPDATE,
  ],
  updates: true,
  strangers: false,
  // Each part stands on a line of its own.
  row: ({ name, versions, severity, title, url, fix, direct }) =>
    [
      `- ${name}, ${severity}: ${title}`,
      `  Versions with the fault: ${versions}`,
      `  Address: ${url}`,
      fix ? `  Repaired by: ${fix.name} ${fix.version}` : '',
      direct === null
        ? ''
        : direct
          ? '  The product names this package itself.'
          : '  Another package brings this one.',
    ]
      .filter(Boolean)
      .join('\n'),
};

/** The same fields as a tool printed them. Nothing in them was checked. */
type Row = Partial<Record<Exclude<keyof Advisory, 'direct'>, unknown>> & {
  direct: boolean | null;
};

/** Reads what a tool printed. null when that is no list of faults. */
type Reader = (out: string, code: number) => Row[] | null;

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? (value as unknown[]) : []);

/** What a tool printed as JSON, or null when it is none. */
export function json(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The lines of an output that holds one JSON value on each. null when a line is no such value. */
function rowsOf(out: string): Record<string, unknown>[] | null {
  const all = out
    .split('\n')
    .filter((row) => row.trim())
    .map(json);
  return all.every(isRecord) ? all : null;
}

const byNpm: Reader = (out) => {
  const all = json(out);
  const found = isRecord(all) ? all['vulnerabilities'] : null;
  if (!isRecord(found)) return null;
  return Object.values(found)
    .filter(isRecord)
    .flatMap((one) =>
      // A text in this list is the name of another package that has the fault.
      listOf(one['via'])
        .filter(isRecord)
        .map((via) => ({
          name: via['name'],
          versions: via['range'],
          severity: via['severity'],
          title: via['title'],
          url: via['url'],
          fix: one['fixAvailable'],
          direct: typeof one['isDirect'] === 'boolean' ? one['isDirect'] : null,
        })),
    );
};

/**
 * One advisory in the older form of the registry, which pnpm prints too. `direct` tells from the
 * ways to the package, each one a list of names, whether the product names it itself.
 */
function older(value: unknown, direct: (ways: string[][]) => boolean | null): Row {
  const one = isRecord(value) ? value : {};
  const ways = listOf(one['findings'])
    .flatMap((found) => (isRecord(found) ? listOf(found['paths']) : []))
    .filter((way) => typeof way === 'string')
    .map((way) => way.split('>'));
  return {
    name: one['module_name'],
    versions: one['vulnerable_versions'],
    severity: one['severity'],
    title: one['title'],
    url: one['url'],
    fix: { name: one['module_name'], version: one['patched_versions'] },
    direct: ways.length ? direct(ways) : null,
  };
}

/**
 * True for an answer about no package. A tool that finds none in the lockfile says that it knows
 * no fault, and that would sound like good news.
 */
const blank = (about: unknown) => isRecord(about) && about['totalDependencies'] === 0;

/** Reads a report in the older form. `length` is that of the way to a package that the product names. */
const byReport =
  (length: number): Reader =>
  (out) => {
    const all = json(out);
    if (!isRecord(all) || !isRecord(all['advisories']) || blank(all['metadata'])) return null;
    return Object.values(all['advisories']).map((one) =>
      older(one, (ways) => ways.some((way) => way.length === length)),
    );
  };

const byYarn1: Reader = (out) => {
  const all = rowsOf(out);
  // The summary comes last. Without it yarn did not get to the end.
  const summary = all?.findLast((row) => row['type'] === 'auditSummary');
  if (!all || !summary || blank(summary['data'])) return null;
  return all
    .filter((row) => row['type'] === 'auditAdvisory')
    .map((row) =>
      older(isRecord(row['data']) ? row['data']['advisory'] : null, (ways) =>
        // A way of two names can begin with a package of the repo itself. yarn 1 does not say so.
        ways.some((way) => way.length === 1) ? true : null,
      ),
    );
};

const byYarn: Reader = (out, code) => {
  // yarn 2 and 3 print one report, and yarn 4 a line for each advisory.
  const report = byReport(1)(out, code);
  if (report) return report;
  const all = rowsOf(out);
  // yarn 4 prints nothing when it knows no fault, and also when it failed without a word.
  if (!all || (!all.length && code !== 0)) return null;
  if (!all.every((row) => isRecord(row['children']))) return null;
  return all.map(({ value, children }) => {
    const one = isRecord(children) ? children : {};
    return {
      name: value,
      versions: one['Vulnerable Versions'],
      severity: one['Severity'],
      title: one['Issue'],
      url: one['URL'],
      direct: Array.isArray(one['Dependents'])
        ? one['Dependents'].some((by) => typeof by === 'string' && by.includes('@workspace:'))
        : null,
    };
  });
};

const byBun: Reader = (out) => {
  const all = json(out);
  if (!isRecord(all) || !Object.values(all).every(Array.isArray)) return null;
  return Object.entries(all).flatMap(([name, found]) =>
    listOf(found).map((value) => {
      const one = isRecord(value) ? value : {};
      return {
        name,
        versions: one['vulnerable_versions'],
        severity: one['severity'],
        title: one['title'],
        url: one['url'],
        direct: null,
      };
    }),
  );
};

interface Way {
  /** How the tool lists the faults of what the lockfile names, and installs nothing. */
  args: (major: number | null) => string[];
  read: Reader;
  /** Settings that the repo cannot change. `home` is the folder that the step can write to. */
  env?: (major: number | null, home: string) => Record<string, string>;
  /** The registry that the tool asks, where that is not the one that the gate opens to by itself. */
  host?: string;
}

/**
 * One more try after a second. By themselves npm and pnpm wait for ten seconds and then for a
 * minute, and Radar would wait with them. pnpm 11 and later has a name of its own for a setting.
 */
const HASTE = Object.fromEntries(
  ['npm_config', 'pnpm_config'].flatMap((name) => [
    [`${name}_fetch_retries`, '1'],
    [`${name}_fetch_retry_mintimeout`, '1000'],
  ]),
);

const WAYS: Record<Manager, Way> = {
  npm: {
    args: () => ['audit', '--json', '--package-lock-only'],
    read: byNpm,
    env: () => HASTE,
  },
  pnpm: {
    args: () => ['audit', '--json'],
    // The way of pnpm begins with the folder of the package that has the dependency.
    read: byReport(2),
    env: () => HASTE,
  },
  // yarn 1 has the address of the registry in its own code. No setting changes it.
  'yarn 1': { args: () => ['audit', '--json'], read: byYarn1, host: YARN_REGISTRY },
  'yarn 2 or later': {
    // yarn 4 also asks for each package whether it is deprecated, unless it is told not to.
    args: (major) => [
      ...['npm', 'audit', '--all', '--recursive', '--json'],
      ...((major ?? 0) >= 4 ? ['--no-deprecations'] : []),
    ],
    read: byYarn,
    env: (major, home) => ({
      // yarn writes down what it read in the lockfile. Without this the file is in the copy.
      YARN_INSTALL_STATE_PATH: path.join(home, 'install-state.gz'),
      // yarn 2 ends at a setting that it does not know.
      ...((major ?? 0) >= 3 && { YARN_NPM_AUDIT_REGISTRY: 'https://registry.npmjs.org' }),
    }),
  },
  bun: { args: () => ['audit', '--json'], read: byBun },
};

const NAME = /^(?:@[\w.~-]+\/)?[\w.~-]+$/;
/** A version, or a range of versions, as npm writes them. */
const RANGE = /^[\w .<>=|^~*+-]{1,300}$/;

const matching = (value: unknown, form: RegExp, max = 300): string | null =>
  typeof value === 'string' && value.length <= max && form.test(value) ? value : null;

/** One advisory with every field checked, or null when it does not show what is wrong with what. */
function advisoryOf({ direct, ...row }: Row): Advisory | null {
  const name = matching(row.name, NAME, 214);
  const versions = matching(row.versions, RANGE);
  const severity = SEVERITIES.find((one) => one === row.severity);
  const title = line(row.title, 200);
  const url = matching(row.url, /^https:\/\/[\w.-]+\/[\w./-]+$/);
  if (!name || !versions || !severity || !title || !url) return null;
  const by = isRecord(row.fix) ? matching(row.fix['name'], NAME, 214) : null;
  const to = isRecord(row.fix) ? matching(row.fix['version'], RANGE) : null;
  return {
    name,
    versions,
    severity,
    title,
    url,
    // The registry writes that no version repairs the fault as a version that nobody can have.
    fix: by && to && !to.startsWith('<0.0.0') ? { name: by, version: to } : null,
    direct,
  };
}

/** The advisories in one order for every tool, the worst first, each one once. */
export function sorted(rows: readonly Row[]): { list: Advisory[]; more: number } | null {
  const known = new Map<string, Advisory>();
  let bad = 0;
  for (const row of rows) {
    const one = advisoryOf(row);
    if (one) known.set([one.name, one.url, one.versions].join('\n'), one);
    else bad++;
  }
  // Rows of which none can be read are not the same as no fault.
  if (!known.size && bad) return null;
  const rank = ({ severity }: Advisory) => SEVERITIES.indexOf(severity);
  const all = [...known.values()].sort(
    (a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name) || a.url.localeCompare(b.url),
  );
  return { list: all.slice(0, GIVEN), more: Math.max(0, all.length - GIVEN) + bad };
}

/** Reads what the tool printed as a list of advisories. null when it is none. */
export function listed(
  tool: Manager,
  out: string,
  code: number,
): { list: Advisory[]; more: number } | null {
  const rows = WAYS[tool].read(out, code);
  return rows && sorted(rows);
}

/**
 * Copies the files of a clone that name packages: the lockfile and each package.json. No other
 * file is there for the tool, so it finds no code of the repo, and no settings that name another
 * registry. yarn 2 or later is the exception, see `audit`.
 */
async function pick(clone: string, to: string): Promise<void> {
  const git = async (args: string[], input?: string) => {
    const at = [`--git-dir=${path.join(clone, '.git')}`, `--work-tree=${clone}`];
    const did = await exec('git', [...at, ...args], {
      cwd: clone,
      // git starts no program for a file that the settings of the user name.
      env: { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
      input,
      timeout: 30_000,
    });
    return did.out;
  };
  const names = [...LOCKFILES, ':(glob)**/package.json', '.yarnrc.yml'];
  const found = await git(['ls-files', '-z', '--', ...names]);
  await git(['checkout-index', '-z', '--stdin', `--prefix=${to}`], found);
}

/**
 * The letters that are kept of what a tool prints. yarn 1 prints an advisory again for each way
 * to the package.
 */
const LONG = 20_000_000;

export interface Io {
  tools: () => Tools | null;
  installer: (name: Exclude<Manager, 'npm'>, node: string) => Installer | null;
  gate: (...hosts: string[]) => Promise<Omit<Gate, 'inner'>>;
  shut: (step: Shut) => Promise<ExecResult>;
  /** Where the copy is made. */
  temp: string;
}

/**
 * Asks the package registry which packages of the lockfile of a clone have a known fault. It
 * throws nothing: Radar runs also without the list.
 */
export async function audit(clone: string, io: Partial<Io> = {}): Promise<Audit> {
  const at: Io = { tools, installer, gate: auditGate, shut, temp: os.tmpdir(), ...io };
  let tool: Manager | null = null;
  const no = (why: Unlisted): Audit => ({ ok: false, why, tool });
  let base: string | null = null;
  try {
    base = box(at.temp, 'gritship-audit-');
    const repo = path.join(base, 'box', 'repo');
    await pick(clone, repo + path.sep);
    const by = managerOf(repo);
    if (!by) return no('lockfile');
    const found = at.tools();
    if (!found) return no('tools');
    tool = by;
    const own = by === 'npm' ? undefined : at.installer(by, found.node);
    if (own === null) return no('tools');
    // yarn 2 or later finds the versions of a catalog in this file alone. It can name a plugin
    // too, which is code of the repo. yarn then has to do without the file.
    if (by !== 'yarn 2 or later' || plugged(repo)) {
      fs.rmSync(path.join(repo, '.yarnrc.yml'), { force: true });
    }
    const way = WAYS[by];
    const home = path.join(base, 'box', 'home');
    const major = own?.major ?? null;
    const door = await at.gate(...(way.host ? [way.host] : []));
    if (mute(own)) door.free();
    const did = await at
      .shut({
        phase: 'audit',
        base,
        cmd: [...(own?.cmd ?? [found.node, found.npm]), ...way.args(major)],
        tools: found,
        installer: own,
        cache: path.join(home, 'cache'),
        minutes: 1,
        port: door.port,
        pass: door.pass,
        env: way.env?.(major, home),
        last: LONG,
      })
      .finally(door.close);
    // A text that was cut lacks its beginning.
    const list = did.out.length < LONG ? listed(by, did.out, did.code) : null;
    if (list) return { ok: true, ...list };
    if (did.code === 127) return no('failed');
    const met = door.met();
    if (met === false) return no('offline');
    if (did.code === 124) return no('late');
    if (met === null) return no('broken');
    return no(did.code === 0 ? 'unreadable' : 'refused');
  } catch {
    return no('failed');
  } finally {
    if (base) drop(base);
  }
}

/** Looks the advisories up for a run. A website has no lockfile. */
export const advisories = (ask: (clone: string) => Promise<Audit> = audit): Look =>
  look(ADVISORIES, (project, folder) => (project.repo ? ask(path.join(folder, 'repo')) : null));
