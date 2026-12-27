import fs from 'node:fs';
import path from 'node:path';
import type { UsageBucket, UsageSummary } from '../../shared/usage';
import { isRecord, type EngineName, type Usage } from './ask';
import { write } from './atomic';
import { dayOf } from './day';
import { projectsRoot } from './project';

const DAYS_KEPT = 14;
const defaultRoot = () => path.dirname(projectsRoot);
const fileOf = (root: string) => path.join(root, 'usage.json');

interface StoredDay extends UsageBucket {
  projects: Record<string, UsageBucket>;
}

interface Stored {
  days: Record<string, StoredDay>;
}

const emptyBucket = (): UsageBucket => ({
  runs: 0,
  input: 0,
  cached: 0,
  output: 0,
  byEngine: { claude: 0, agy: 0, codex: 0 },
});

/** A project can have a name that every object has, such as `constructor`. This one has none. */
const byName = (): Record<string, UsageBucket> =>
  Object.create(null) as Record<string, UsageBucket>;

const safeCount = (v: unknown): number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0;

function readBucket(raw: unknown): UsageBucket {
  if (!isRecord(raw)) return emptyBucket();
  const byEngine = isRecord(raw['byEngine']) ? raw['byEngine'] : {};
  return {
    runs: safeCount(raw['runs']),
    input: safeCount(raw['input']),
    cached: safeCount(raw['cached']),
    output: safeCount(raw['output']),
    byEngine: {
      claude: safeCount(byEngine['claude']),
      agy: safeCount(byEngine['agy']),
      codex: safeCount(byEngine['codex']),
    },
  };
}

function addInto(target: UsageBucket, engine: EngineName, usage: Usage | null): void {
  target.runs += 1;
  target.byEngine[engine] += 1;
  if (usage) {
    target.input += safeCount(usage.input);
    target.cached += safeCount(usage.cached);
    target.output += safeCount(usage.output);
  }
}

function mergeInto(target: UsageBucket, source: UsageBucket): void {
  target.runs += source.runs;
  target.input += source.input;
  target.cached += source.cached;
  target.output += source.output;
  target.byEngine.claude += source.byEngine.claude;
  target.byEngine.agy += source.byEngine.agy;
  target.byEngine.codex += source.byEngine.codex;
}

function load(root: string): Stored {
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(fileOf(root), 'utf8'));
    if (!isRecord(raw) || !isRecord(raw['days'])) return { days: {} };
    const days: Record<string, StoredDay> = {};
    for (const [day, entry] of Object.entries(raw['days'])) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !isRecord(entry)) continue;
      const projects = byName();
      if (isRecord(entry['projects'])) {
        for (const [project, bucket] of Object.entries(entry['projects'])) {
          if (project.length > 0 && project.length <= 120) projects[project] = readBucket(bucket);
        }
      }
      days[day] = { ...readBucket(entry), projects };
    }
    return { days };
  } catch {
    return { days: {} };
  }
}

function save(root: string, stored: Stored): void {
  try {
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    write(fileOf(root), stored);
  } catch {
    // Telemetry must never fail an AI job.
  }
}

/** Records one AI tool run's aggregate token counts. Keeps the newest 14 days that had a run. */
export function recordUsage(
  entry: { engine: EngineName; project?: string | null; usage: Usage | null },
  root = defaultRoot(),
  now = new Date(),
): void {
  const stored = load(root);
  const key = dayOf(now);
  const day = stored.days[key] ?? { ...emptyBucket(), projects: byName() };
  addInto(day, entry.engine, entry.usage);
  if (entry.project) {
    const bucket = day.projects[entry.project] ?? emptyBucket();
    addInto(bucket, entry.engine, entry.usage);
    day.projects[entry.project] = bucket;
  }
  stored.days[key] = day;

  const kept = Object.keys(stored.days).sort().slice(-DAYS_KEPT);
  const pruned: Record<string, StoredDay> = {};
  for (const k of kept) {
    const d = stored.days[k];
    if (d) pruned[k] = d;
  }
  save(root, { days: pruned });
}

/** Summarizes local AI plan usage for today, the last 7 days, and each project (last 7 days). */
export function usageSummary(root = defaultRoot(), now = new Date()): UsageSummary {
  const stored = load(root);
  const todayKey = dayOf(now);
  const today = stored.days[todayKey] ? readBucket(stored.days[todayKey]) : emptyBucket();
  const week = emptyBucket();
  const byProject = byName();
  // From the oldest day on: the screen keeps this order for projects with as many runs.
  for (let back = 6; back >= 0; back--) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
    const saved = stored.days[dayOf(day)];
    if (!saved) continue;
    mergeInto(week, readBucket(saved));
    for (const [project, bucket] of Object.entries(saved.projects)) {
      const target = byProject[project] ?? emptyBucket();
      mergeInto(target, bucket);
      byProject[project] = target;
    }
  }

  return { today, week, byProject };
}
