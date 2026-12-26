import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { UsageBucket, UsageDay, UsageSummary } from '../../shared/usage';
import { isRecord, type EngineName, type Usage } from './ask';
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
  byEngine: { claude: 0, agy: 0 },
});

const dayKey = (date: Date): string => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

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
}

function load(root: string): Stored {
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(fileOf(root), 'utf8'));
    if (!isRecord(raw) || !isRecord(raw['days'])) return { days: {} };
    const days: Record<string, StoredDay> = {};
    for (const [day, entry] of Object.entries(raw['days'])) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !isRecord(entry)) continue;
      const projects: Record<string, UsageBucket> = {};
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
    const draft = `${fileOf(root)}.${process.pid}.${crypto.randomUUID()}.tmp`;
    try {
      fs.writeFileSync(draft, JSON.stringify(stored, null, 2) + '\n', { mode: 0o600 });
      fs.renameSync(draft, fileOf(root));
    } finally {
      fs.rmSync(draft, { force: true });
    }
  } catch {
    // Telemetry must never fail an AI job.
  }
}

/** Records one AI tool run's aggregate token counts. Keeps only the newest 14 calendar days. */
export function recordUsage(
  entry: { engine: EngineName; project?: string | null; usage: Usage | null },
  root = defaultRoot(),
  now = new Date(),
): void {
  const stored = load(root);
  const key = dayKey(now);
  const day = stored.days[key] ?? { ...emptyBucket(), projects: {} };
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
  const todayKey = dayKey(now);
  const weekKeys = new Set<string>();
  const days: UsageDay[] = [];
  for (let back = DAYS_KEPT - 1; back >= 0; back--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
    const key = dayKey(d);
    if (back < 7) weekKeys.add(key);
    const saved = stored.days[key];
    days.push({
      day: key,
      ...(saved ? readBucket(saved) : emptyBucket()),
    });
  }

  const today = stored.days[todayKey] ? readBucket(stored.days[todayKey]) : emptyBucket();
  const week = emptyBucket();
  const byProject: Record<string, UsageBucket> = {};
  for (const key of weekKeys) {
    const saved = stored.days[key];
    if (!saved) continue;
    mergeInto(week, readBucket(saved));
    for (const [project, bucket] of Object.entries(saved.projects)) {
      const target = byProject[project] ?? emptyBucket();
      mergeInto(target, bucket);
      byProject[project] = target;
    }
  }

  return { today, week, byProject, days };
}
