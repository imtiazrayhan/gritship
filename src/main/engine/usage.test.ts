import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { recordUsage, usageSummary } from './usage';

const made: string[] = [];
const temp = () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-usage-')));
  made.push(dir);
  return dir;
};

afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('usage', () => {
  it('returns zeroed summary when no usage has been recorded or file is corrupt', () => {
    const root = temp();
    const empty = usageSummary(root, new Date(2026, 11, 25));
    expect(empty.today.runs).toBe(0);
    expect(empty.week.runs).toBe(0);
    expect(empty.days).toHaveLength(14);
    expect(empty.byProject).toEqual({});

    fs.writeFileSync(path.join(root, 'usage.json'), 'broken');
    expect(usageSummary(root, new Date(2026, 11, 25)).week.runs).toBe(0);
  });

  // The user who may open every file cannot make one that is shut.
  it.skipIf(process.getuid?.() === 0)('writes over no file that it may not open', () => {
    const root = temp();
    const file = path.join(root, 'usage.json');
    const now = new Date(2026, 11, 25);
    const usage = { input: 1, cached: 0, output: 1 };
    recordUsage({ engine: 'claude', usage }, root, now);
    recordUsage({ engine: 'claude', usage }, root, now);
    fs.chmodSync(file, 0o000);

    recordUsage({ engine: 'claude', usage }, root, now);

    fs.chmodSync(file, 0o600);
    expect(usageSummary(root, now).today.runs).toBe(2);
  });

  it('aggregates daily, 7-day, per-engine, and per-project token counts privately', () => {
    const root = temp();
    const today = new Date(2026, 11, 25, 12, 0);
    const yesterday = new Date(2026, 11, 24, 12, 0);
    const old = new Date(2026, 11, 10, 12, 0);

    recordUsage(
      { engine: 'claude', project: 'alpha', usage: { input: 1000, cached: 4000, output: 300 } },
      root,
      today,
    );
    recordUsage(
      { engine: 'agy', project: 'alpha', usage: { input: 500, cached: 500, output: 200 } },
      root,
      today,
    );
    recordUsage(
      { engine: 'claude', project: 'beta', usage: { input: 2000, cached: 1000, output: 400 } },
      root,
      yesterday,
    );
    // Older than 7 days: stays in 14d window if within 14d, excluded from 7d week summary.
    recordUsage(
      { engine: 'claude', project: 'alpha', usage: { input: 9999, cached: 0, output: 999 } },
      root,
      old,
    );

    const summary = usageSummary(root, today);
    expect(summary.today).toEqual({
      runs: 2,
      input: 1500,
      cached: 4500,
      output: 500,
      byEngine: { claude: 1, agy: 1 },
    });
    expect(summary.week).toEqual({
      runs: 3,
      input: 3500,
      cached: 5500,
      output: 900,
      byEngine: { claude: 2, agy: 1 },
    });
    expect(summary.byProject['alpha']).toMatchObject({ runs: 2, input: 1500 });
    expect(summary.byProject['beta']).toMatchObject({ runs: 1, input: 2000 });
    expect(fs.statSync(path.join(root, 'usage.json')).mode & 0o777).toBe(0o600);
  });
});
