import type { Arm, Funnel, PostHogConfig, PostHogData } from '../../shared/outcomes';
import { request } from './outcomeRequest';
import { configOf } from './outcomeState';

const DAY = 86400;
type Experiment = NonNullable<PostHogConfig['experiment']>;

function time(seconds: number): string {
  // DateTime stores unsigned 32-bit epoch seconds.
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > 0xffffffff)
    throw new Error('Invalid PostHog date.');
  return `toDateTime(${seconds})`;
}
const range = (start: number, end: number) =>
  `timestamp >= ${time(start)} AND timestamp < ${time(end)}`;

// Keep timestamps as DateTime64 for ordering. Epoch bounds and elapsed seconds avoid
// project-local midnight and daylight saving changes.
function within(anchor: string, events: string, returning = false): string {
  const lower = returning ? `addSeconds(${anchor}, ${7 * DAY})` : anchor;
  const upper = `addSeconds(${anchor}, ${returning ? 14 * DAY : DAY})`;
  return `arrayExists(t -> t >= ${lower} AND t < ${upper}, ${events})`;
}

function funnels({ visit, signup, activation }: PostHogConfig, today: number): string {
  const anchors: string[] = [];
  const counts: string[] = [];
  for (const [period, offset] of [
    ['current', 0],
    ['previous', 7],
  ] as const) {
    // Use the first qualifying anchor in each week. Keep all follow-up events so
    // an earlier activation cannot hide a later return.
    for (const [kind, event, events, delay] of [
      ['visit', visit, 'signups', 1],
      ['signup', signup, 'activations', 1],
      ['return', signup, 'activations', 14],
    ] as const) {
      const anchor = `${period}_${kind}`;
      const end = today - (offset + delay) * DAY;
      const start = end - 7 * DAY;
      anchors.push(`minIf(timestamp, event = '${event}' AND ${range(start, end)}) AS ${anchor}`);
      // minIf on an empty set may return the epoch.
      const present = `${anchor} >= ${time(start)}`;
      counts.push(
        `countIf(${present})`,
        `countIf(${present} AND ${within(anchor, events, kind === 'return')})`,
      );
    }
  }
  return `SELECT ${counts.join(', ')}
    FROM (
      SELECT ${anchors.join(', ')},
        groupArrayIf(timestamp, event = '${signup}') AS signups,
        groupArrayIf(timestamp, event = '${activation}') AS activations
      FROM events
      WHERE ${range(today - 28 * DAY, today)}
        AND event IN ('${visit}', '${signup}', '${activation}')
      GROUP BY person_id
    )`;
}

function exposureQuery(
  e: Experiment,
  outcome: string,
  now: number,
): { sql: string; complete: boolean; safety: boolean } {
  const safety = e.startedAt !== undefined;
  const start = e.startedAt ?? Date.parse(e.start) / 1000;
  const end = start + e.days * DAY;
  const called = `event = '$feature_flag_called' AND properties.$feature_flag = '${e.flag}' AND timestamp < ${time(end)}`;
  const assignments = [e.control, e.variant].map(
    (arm) => `length(arms) = 1 AND has(arms, '${arm}')`,
  );
  const errors = within('exposure', 'exceptions');
  const counts = assignments.flatMap((assigned) => {
    const mature = `${assigned} AND exposure <= ${time(now - DAY)}`;
    return [
      `countIf(${mature})`,
      `countIf(${mature} AND ${within('exposure', 'outcomes')})`,
      `countIf(${mature} AND ${errors})`,
    ];
  });
  if (safety) {
    // People with only follow-up events have no assignment to assess.
    counts.push(
      `countIf(length(arms) > 1 OR (length(arms) = 1 AND NOT has(arms, '${e.control}') AND NOT has(arms, '${e.variant}')))`,
    );
    for (const assigned of assignments)
      counts.push(`countIf(${assigned})`, `countIf(${assigned} AND ${errors})`);
  }
  // Check assignments throughout enrollment, even after a person's first 24 hours.
  const sql = `SELECT ${counts.join(', ')}
    FROM (
      SELECT minIf(timestamp, ${called}) AS exposure,
        groupUniqArrayIf(coalesce(toString(properties.$feature_flag_response), ''), ${called}) AS arms,
        groupArrayIf(timestamp, event = '${outcome}') AS outcomes,
        groupArrayIf(timestamp, event = '$exception') AS exceptions
      FROM events
      WHERE ${range(start, Math.min(now, end + DAY))}
        AND ((${called}) OR event IN ('${outcome}', '$exception'))
      GROUP BY person_id
    )`;
  return { sql, complete: now >= end + DAY, safety };
}

const invalid = () => new Error('Invalid PostHog response.');

function funnel(row: number[], offset: number): Funnel {
  const rate = (i: number) => {
    const total = row[offset + i]!,
      success = row[offset + i + 1]!;
    if (success > total) throw invalid();
    return { total, success };
  };
  return { conversion: rate(0), activation: rate(2), retention: rate(4) };
}

export async function posthog(
  input: PostHogConfig,
  token: string,
  now: Date,
): Promise<PostHogData> {
  const seconds = Math.floor(now.getTime() / 1000);
  // configOf allowlists event and flag literals, excluding quotes and escapes.
  const config = configOf(input);
  if (config.source !== 'posthog' || typeof token !== 'string' || !/^[!-~]{1,1024}$/.test(token))
    throw new Error('Invalid PostHog settings.');

  const host = config.region === 'us' ? 'us.posthog.com' : 'eu.posthog.com';
  const url = `https://${host}/api/projects/${config.project}/query/`;
  async function query(sql: string, size: number): Promise<number[]> {
    const response = await request(url, {
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: { kind: 'HogQLQuery', query: sql } }),
    }).catch(() => {
      throw new Error('PostHog request failed.');
    });
    const rows =
      response && typeof response === 'object' && 'results' in response && response.results;
    if (
      !Array.isArray(rows) ||
      rows.length !== 1 ||
      !Array.isArray(rows[0]) ||
      rows[0].length !== size ||
      !rows[0].every((n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0)
    )
      throw invalid();
    return rows[0];
  }

  const plan = config.experiment;
  const outcome = plan?.metric === 'conversion' ? config.signup : config.activation;
  const experiment = plan && exposureQuery(plan, outcome, seconds);
  const row = await query(funnels(config, Math.floor(seconds / DAY) * DAY), 12);
  const data: PostHogData = {
    source: 'posthog',
    current: funnel(row, 0),
    previous: funnel(row, 6),
  };
  if (experiment) {
    const values = await query(experiment.sql, experiment.safety ? 11 : 6);
    const arm = (i: number) => {
      const exposed = values[i]!,
        converted = values[i + 1]!,
        errors = values[i + 2]!;
      if (converted > exposed || errors > exposed) throw invalid();
      return { exposed, converted, errors };
    };
    data.experiment = { control: arm(0), variant: arm(3), complete: experiment.complete };
    if (experiment.safety) {
      const safetyArm = (i: number, mature: Arm) => {
        const exposed = values[i]!,
          errors = values[i + 1]!;
        const recent = exposed - mature.exposed;
        const recentErrors = errors - mature.errors;
        if (recentErrors < 0 || recentErrors > recent || (experiment.complete && recent !== 0))
          throw invalid();
        return { exposed, errors };
      };
      data.experiment.safety = {
        invalid: values[6]!,
        control: safetyArm(7, data.experiment.control),
        variant: safetyArm(9, data.experiment.variant),
      };
    }
  }
  return data;
}
