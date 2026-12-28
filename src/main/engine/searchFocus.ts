import { confirmed } from '../../shared/deployment';
import { createHash } from 'node:crypto';
import type { Task } from '../../shared/board';
import type {
  Comparison,
  Observation,
  PageChange,
  SearchFocus,
  SearchPair,
  Totals,
} from '../../shared/pulse';
import { isRecord } from './ask';
import { pacific, shift, type Query } from './searchConsole';

const historyLimit = 12;
const pendingLimit = 3;

function pair(property: string, page: unknown, query: unknown): SearchPair | null {
  if (
    typeof page !== 'string' ||
    typeof query !== 'string' ||
    !query.trim() ||
    query.length > 120 ||
    /[\p{C}<>@]/u.test(query)
  )
    return null;
  if (!publicPath(property, page)) return null;
  const key =
    'pulse-' +
    createHash('sha256')
      .update(JSON.stringify([page, query]))
      .digest('hex')
      .slice(0, 16);
  return { page, query, key };
}

// Only public paths in this property can enter the existing site review. Drop URL parameters and fragments.
function publicPath(property: string, page: unknown): page is string {
  if (typeof page !== 'string') return false;
  if (page.length > 300 || !/^https?:\/\/[a-z0-9.-]+\/[a-zA-Z0-9._~/-]*$/.test(page)) return false;
  let url: URL;
  try {
    url = new URL(page);
  } catch {
    return false;
  }
  if (url.href !== page) return false;
  if (property.startsWith('sc-domain:')) {
    const domain = property.slice(10);
    if (url.hostname !== domain && !url.hostname.endsWith('.' + domain)) return false;
  } else if (!page.startsWith(property)) return false;
  return true;
}

function totals(raw: unknown): Totals {
  if (!isRecord(raw)) throw new Error();
  const { clicks, impressions, position } = raw;
  if (
    typeof clicks !== 'number' ||
    typeof impressions !== 'number' ||
    typeof position !== 'number' ||
    !Number.isSafeInteger(clicks) ||
    !Number.isSafeInteger(impressions) ||
    clicks < 0 ||
    impressions < 1 ||
    clicks > impressions ||
    !Number.isFinite(position) ||
    position < 1 ||
    position > 1e9
  )
    throw new Error();
  return { clicks, impressions, position };
}

function comparison(property: string, raw: unknown): Comparison | null {
  if (raw === null) return null;
  if (!isRecord(raw) || typeof raw.end !== 'string' || shift(raw.end, 0) !== raw.end)
    throw new Error();
  const target = pair(property, raw.page, raw.query);
  if (target && raw.key === target.key + '-expand') target.key = raw.key;
  if (!target || target.key !== raw.key) throw new Error();
  return {
    ...target,
    end: raw.end,
    before: totals(raw.before),
    after: totals(raw.after),
    pageBefore: totals(raw.pageBefore),
    pageAfter: totals(raw.pageAfter),
  };
}

export function focusOf(property: string, value: unknown): SearchFocus | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value) || typeof value.failed !== 'boolean') throw new Error();
  const identity = (row: unknown) => {
    if (!isRecord(row)) throw new Error();
    const { task, added } = row;
    if (
      typeof task !== 'number' ||
      !Number.isSafeInteger(task) ||
      task < 1 ||
      typeof added !== 'string' ||
      !Number.isFinite(Date.parse(added))
    )
      throw new Error();
    return { task, added };
  };
  const read = (row: unknown): Observation => {
    if (!isRecord(row)) throw new Error();
    const { event, kind, result } = row;
    if (
      typeof event !== 'string' ||
      shift(event, 0) !== event ||
      (kind !== 'release' && kind !== 'merge')
    )
      throw new Error();
    return { ...identity(row), event, kind, result: comparison(property, result) };
  };
  const focus: SearchFocus = {
    candidate: comparison(property, value.candidate),
    observation: value.observation === null ? null : read(value.observation),
    failed: value.failed,
  };
  if (value.pages !== undefined) {
    if (!Array.isArray(value.pages) || value.pages.length > 50) throw new Error();
    focus.pages = value.pages.map((row: unknown) => {
      if (
        !isRecord(row) ||
        !publicPath(property, row.page) ||
        typeof row.end !== 'string' ||
        shift(row.end, 0) !== row.end
      )
        throw new Error();
      return { page: row.page, end: row.end, before: totals(row.before), after: totals(row.after) };
    });
  }
  if (value.history !== undefined) {
    if (!Array.isArray(value.history) || value.history.length > historyLimit) throw new Error();
    focus.history = value.history.map(read);
  }
  if (value.pending !== undefined) {
    if (!Array.isArray(value.pending) || value.pending.length > pendingLimit) throw new Error();
    focus.pending = value.pending.map((row) => {
      if (!isRecord(row)) throw new Error();
      const target = comparison(property, row.target);
      if (!target) throw new Error();
      return { ...identity(row), target };
    });
  }
  return focus;
}

function signal(before: Totals, after: Totals, pageBefore?: Totals, pageAfter?: Totals) {
  if (Math.min(before.impressions, after.impressions) < 100) return null;
  const delta = after.clicks - before.clicks;
  const pageDelta = pageAfter && pageBefore ? pageAfter.clicks - pageBefore.clicks : undefined;
  const threshold = Math.max(3, before.clicks * 0.2);
  const pageThreshold = Math.max(3, (pageBefore?.clicks ?? 0) * 0.2);
  if (delta >= threshold && (pageDelta === undefined || pageDelta >= pageThreshold))
    return { expand: true, score: delta };
  const gap = (before.clicks * after.impressions) / before.impressions - after.clicks;
  const loss =
    -delta >= threshold && (pageDelta === undefined || -pageDelta >= pageThreshold) ? -delta : 0;
  const score = Math.max(gap, loss);
  return score >= 3 ? { expand: false, score } : null;
}

export function growing(row: Comparison) {
  return signal(row.before, row.after, row.pageBefore, row.pageAfter)?.expand === true;
}

// Page totals cannot be reconstructed by summing the top query pairs. Missing
// rows in either week's sample give us no basis for a comparison.
export async function pageChanges(
  property: string,
  query: Query,
  end: string,
  host: string,
): Promise<PageChange[]> {
  const week = async (last: string) => {
    const map = new Map<string, Totals>();
    for (const row of await query(shift(last, -6), last, ['page'])) {
      if (!isRecord(row) || !Array.isArray(row.keys) || row.keys.length !== 1) throw new Error();
      const page: unknown = row.keys[0];
      if (!publicPath(property, page) || new URL(page).hostname !== host) continue;
      if (map.has(page)) throw new Error();
      map.set(page, totals(row));
    }
    return map;
  };
  const [prior, recent] = await Promise.all([week(shift(end, -7)), week(end)]);
  const changes: PageChange[] = [];
  for (const [page, after] of recent) {
    const before = prior.get(page);
    if (before && signal(before, after)) changes.push({ page, end, before, after });
  }
  return changes;
}

async function ranked(
  property: string,
  query: Query,
  end: string,
  skip: Set<string>,
  pages: Set<string>,
  history: Observation[],
  host?: string,
) {
  const get = async (last: string) => {
    const rows = await query(shift(last, -6), last, ['page', 'query']);
    const map = new Map<string, SearchPair & Totals>();
    for (const row of rows) {
      if (!isRecord(row) || !Array.isArray(row.keys) || row.keys.length !== 2) throw new Error();
      const target = pair(property, row.keys[0], row.keys[1]);
      if (!target || (host && new URL(target.page).hostname !== host)) continue;
      if (map.has(target.key)) throw new Error();
      map.set(target.key, { ...target, ...totals(row) });
    }
    return map;
  };
  const [recent, prior] = await Promise.all([get(end), get(shift(end, -7))]);
  const choices = [];
  for (const row of recent.values()) {
    const before = prior.get(row.key);
    if (!before || pages.has(row.page)) continue;
    const opportunity = signal(before, row);
    if (!opportunity) continue;
    const key = opportunity.expand ? row.key + '-expand' : row.key;
    if (!skip.has(key))
      choices.push({ target: { page: row.page, query: row.query, key }, ...opportunity });
  }
  // Only break ties. A decline after a release is a reason to give another page a turn,
  // but cannot tell us that the change caused it. A merge alone says nothing about deployment.
  const declined = new Map<string, boolean>();
  for (const { kind, event, result } of history) {
    if (kind === 'release' && result && end <= shift(event, 90) && !declined.has(result.page))
      declined.set(
        result.page,
        result.pageAfter.clicks < result.pageBefore.clicks &&
          result.after.clicks < result.before.clicks,
      );
  }
  const order = (page: string) => (declined.get(page) ? 1 : 0);
  choices.sort((a, b) => b.score - a.score || order(a.target.page) - order(b.target.page));
  // Bound filtered requests even when the leading pairs lack usable page totals.
  for (const choice of choices.slice(0, 3)) {
    const match = await compare(query, choice.target, end, false);
    if (
      match &&
      signal(match.before, match.after, match.pageBefore, match.pageAfter)?.expand === choice.expand
    )
      return match;
  }
  return null;
}

async function compare(
  query: Query,
  target: SearchPair,
  end: string,
  aroundEvent: boolean,
): Promise<Comparison | null> {
  const get = async (last: string, term: boolean) => {
    const filters = [{ dimension: 'page', expression: target.page }];
    if (term) filters.push({ dimension: 'query', expression: target.query });
    const rows = await query(shift(last, -6), last, [], filters);
    if (rows.length > 1) throw new Error();
    return rows.length ? totals(rows[0]) : null;
  };
  const previous = shift(end, aroundEvent ? -8 : -7);
  const [before, after, pageBefore, pageAfter] = await Promise.all([
    get(previous, true),
    get(end, true),
    get(previous, false),
    get(end, false),
  ]);
  return before && after && pageBefore && pageAfter
    ? { ...target, before, after, pageBefore, pageAfter, end }
    : null;
}

function anchor(task: Task) {
  const work = task.forged;
  if (!work?.ok) return null;
  const release = work.released;
  if (release?.ok) {
    if (
      (release.deployment && !confirmed(release)) ||
      release.test !== 'held' ||
      release.undo ||
      (release.trial &&
        (!release.trial.end ||
          !release.trial.end.ran ||
          release.trial.end.left.length ||
          !release.trial.end.steps.length ||
          release.trial.end.steps.some((step) => !step.ok || step.empty)))
    )
      return null;
    return {
      kind: 'release' as const,
      event: pacific(new Date(release.deployment?.at ?? release.at)),
    };
  }
  const pull = work.opened;
  return pull?.ok && pull.end?.as === 'merged'
    ? { kind: 'merge' as const, event: pacific(new Date(pull.end.at)) }
    : null;
}

export async function followSearch(
  property: string,
  query: Query,
  end: string,
  prior: SearchFocus,
  tasks: Task[],
  host?: string,
): Promise<SearchFocus> {
  const own = tasks.filter((t) => t.agent === 'growth' && !t.outside && t.kind === 'content');
  const tracked = [...(prior.pending ?? [])];
  const candidate = prior.candidate;
  const linked = candidate && own.find((t) => t.key === candidate.key);
  if (candidate && linked && !tracked.some((row) => row.target.key === candidate.key))
    tracked.push({ target: candidate, task: linked.id, added: linked.added });
  const pending: typeof tracked = [];
  let observation = prior.observation;
  if (
    observation &&
    !observation.result &&
    tracked.some((row) => row.task === observation?.task && row.added === observation.added)
  )
    observation = null;
  const history = [...(prior.history ?? (observation?.result ? [observation] : []))];
  const pages = new Set<string>();
  for (const row of tracked) {
    const task = own.find(
      (t) => t.id === row.task && t.added === row.added && t.key === row.target.key,
    );
    if (!task) continue;
    const shipped = anchor(task);
    if (shipped) {
      const last = shift(shipped.event, 7);
      const result = end >= last ? await compare(query, row.target, last, true) : null;
      observation = { task: row.task, added: row.added, ...shipped, result };
      if (result || end >= shift(last, 7)) {
        history.unshift(observation);
        if (end < shift(shipped.event, 28)) pages.add(row.target.page);
        continue;
      }
    } else {
      const work = task.forged;
      const release = work?.ok ? work.released : null;
      if (
        release?.ok
          ? release.undo ||
            (release.test !== null &&
              !(
                release.test === 'held' &&
                (release.trial?.end === null ||
                  (release.deployment &&
                    !confirmed(release) &&
                    !release.trial &&
                    !release.expectsTrial &&
                    end < shift(pacific(new Date(release.at)), 2)))
              ))
          : task.closed || (work?.ok && work.opened?.ok && work.opened.end)
      )
        continue;
    }
    pending.push(row);
    pages.add(row.target.page);
  }
  for (const item of history) {
    if (item.result && end < shift(item.event, 28)) pages.add(item.result.page);
  }
  // Without a live host Beacon cannot take a second page. Keep the current one visible.
  const next =
    pending.length >= pendingLimit || (pending.length && !host)
      ? null
      : await ranked(property, query, end, new Set(tasks.map((t) => t.key)), pages, history, host);
  return {
    candidate: next ?? pending[0]?.target ?? null,
    observation,
    failed: false,
    ...(pending.length ? { pending } : {}),
    ...(history.length ? { history: history.slice(0, historyLimit) } : {}),
  };
}
