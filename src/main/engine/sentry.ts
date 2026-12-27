import type { Errors, SentryConfig } from '../../shared/outcomes';
import { request } from './outcomeRequest';

const DAY = 86_400_000;
// A full page is displayed as 100+.
const LIMIT = 100;
const hosts = { us: 'us.sentry.io', eu: 'de.sentry.io', global: 'sentry.io' };

function id(value: unknown): value is string {
  return typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value);
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function identifier(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$/.test(value);
}

// Sentry accepts either an ID or a slug. Keep IDs as strings to avoid rounding.
function matches(
  value: unknown,
  expected: string,
): value is Record<string, unknown> & { id: string } {
  return (
    record(value) &&
    id(value.id) &&
    (/^\d+$/.test(expected) ? value.id === expected : value.slug === expected)
  );
}

export async function sentry(config: SentryConfig, token: string, now: Date): Promise<Errors> {
  const { organization, project, region } = config;
  if (
    config.source !== 'sentry' ||
    typeof region !== 'string' ||
    !Object.hasOwn(hosts, region) ||
    !identifier(organization) ||
    !identifier(project) ||
    typeof token !== 'string' ||
    !/^[A-Za-z0-9._~+/-]{1,4096}={0,2}$/.test(token) ||
    !(now instanceof Date) ||
    !Number.isFinite(now.getTime())
  ) {
    throw new Error('Invalid Sentry settings.');
  }

  const end = now.toISOString();
  const middle = new Date(now.getTime() - DAY).toISOString();
  const start = new Date(now.getTime() - 2 * DAY).toISOString();
  const get = async (path: string) => {
    try {
      return await request(`https://${hosts[region]}/api/0/${path}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // Even JSON parse errors can include parts of the response.
      throw new Error('Could not read Sentry.');
    }
  };

  const found = await get(`projects/${organization}/${project}/`);
  if (!matches(found, project) || !matches(found.organization, organization)) {
    throw new Error('Could not verify the Sentry project.');
  }

  // Omit environment on both endpoints to include every environment.
  const base = `organizations/${organization}`;
  const events = async (start: string, end: string) => {
    const query = new URLSearchParams({
      project: found.id,
      dataset: 'errors',
      field: 'count()',
      start,
      end,
    });
    const result = await get(`${base}/events/?${query}`);
    const rows: unknown = record(result) && result.data;
    const row: unknown = Array.isArray(rows) && rows.length === 1 && rows[0];
    const count = record(row) && row['count()'];
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
      throw new Error('Invalid Sentry event count.');
    }
    return count;
  };

  const query = new URLSearchParams({
    project: found.id,
    query: 'is:unresolved',
    limit: String(LIMIT),
    groupStatsPeriod: '',
  });
  const issues = await get(`${base}/issues/?${query}`);
  if (!Array.isArray(issues) || issues.length > LIMIT)
    throw new Error('Invalid Sentry issue list.');
  const ids = new Set<string>();
  for (const issue of issues as unknown[]) {
    if (
      !record(issue) ||
      issue.status !== 'unresolved' ||
      !matches(issue.project, found.id) ||
      !id(issue.id) ||
      ids.has(issue.id)
    ) {
      throw new Error('Invalid Sentry issue.');
    }
    ids.add(issue.id);
  }

  const [current, previous] = await Promise.all([events(middle, end), events(start, middle)]);
  return { source: 'sentry', current, previous, unresolved: ids.size };
}
