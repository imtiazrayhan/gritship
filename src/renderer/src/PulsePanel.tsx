import { useEffect, useState } from 'react';
import type { Task } from '../../shared/board';
import type { Pulse, PulseResult, SearchWeek, Comparison, Totals } from '../../shared/pulse';
import { looking } from './desk';
import { Panel, Switch } from './Parts';
import { to } from './route';

const number = (n: number) => n.toLocaleString();
const pct = (n: number) => (100 * n).toFixed(2) + '%';

export function reading(report: Pulse): string {
  const { current, previous, issue, stale, latest } = report;
  if (issue) return issue;
  if (!latest) return 'Google returned no finalized search days in the last 28 days.';
  if (stale)
    return 'Search data is out of date. Check the connection before acting on these figures.';
  if (!current || !previous)
    return 'Some days are missing. Pulse needs 14 consecutive days to compare weeks.';
  const delta = current.clicks - previous.clicks;
  if (!delta) return 'Clicks were unchanged from the preceding week.';
  const movement =
    number(Math.abs(delta)) +
    (delta > 0 ? ' more' : ' fewer') +
    (Math.abs(delta) === 1 ? ' click' : ' clicks');
  if (
    current.ctr !== null &&
    previous.ctr !== null &&
    current.ctr < previous.ctr &&
    current.impressions >= previous.impressions
  )
    return (
      movement +
      '. Visibility held or grew while click-through fell. Check titles and search queries on high-impression pages.'
    );
  if (delta < 0 && current.impressions < previous.impressions)
    return (
      movement + '. Impressions also fell. Check which pages lost visibility before changing copy.'
    );
  return movement + '. Compare the pages and queries behind this change in Search Console.';
}

export function SearchReading({ report }: { report: Pulse }) {
  const { property, goal, latest, current, previous, stale, issue, checked } = report;
  const metrics: [string, (w: SearchWeek) => string][] = [
    ['Clicks', (w) => number(w.clicks)],
    ['Impressions', (w) => number(w.impressions)],
    ['CTR', (w) => (w.ctr === null ? '—' : pct(w.ctr))],
    ['Avg. position', (w) => (w.position === null ? '—' : w.position.toFixed(1))],
  ];
  return (
    <>
      <div className="body">
        <p className="hint">
          {property} · Google web search · Checked {new Date(checked).toLocaleString()}
        </p>
        {latest && (
          <p className="hint">
            Final data through {latest} (Pacific time)
            {current && ' · ' + current.start + ' to ' + current.end}
            {current && previous && ' vs. ' + previous.start + ' to ' + previous.end}
          </p>
        )}
        <p className={stale || issue ? 'note problem' : 'note'}>{reading(report)}</p>
        {goal !== null && (
          <p className="hint">
            Weekly goal · {number(goal)} clicks
            {current &&
              !stale &&
              !issue &&
              (current.clicks >= goal
                ? ' · Goal reached'
                : ' · ' + number(goal - current.clicks) + ' to go')}
          </p>
        )}
      </div>
      {current && (
        <dl className="stats">
          {metrics.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd className="number">{value(current)}</dd>
              <dd>{previous ? 'Previously ' + value(previous) : 'No comparison'}</dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
}

function clickChange(before: Totals, after: Totals) {
  const n = after.clicks - before.clicks;
  return n === 0
    ? 'unchanged'
    : number(Math.abs(n)) +
        (n > 0 ? ' more' : ' fewer') +
        (Math.abs(n) === 1 ? ' click' : ' clicks');
}

function ChangeNumbers({ row }: { row: Comparison }) {
  const detail = (value: Totals) =>
    number(value.clicks) +
    ' clicks / ' +
    number(value.impressions) +
    ' impressions · ' +
    pct(value.clicks / value.impressions) +
    ' CTR · position ' +
    value.position.toFixed(1);
  return (
    <>
      <p className="note">
        <bdi style={{ overflowWrap: 'anywhere' }}>{row.page}</bdi>
      </p>
      <p className="hint">
        Page · {detail(row.pageBefore)} → {detail(row.pageAfter)}
      </p>
      <p className="note">
        Search term · <bdi style={{ overflowWrap: 'anywhere' }}>{row.query}</bdi>
      </p>
      <p className="hint">
        {detail(row.before)} → {detail(row.after)}
      </p>
    </>
  );
}

export function SearchWork({
  name,
  report,
  tasks,
}: {
  name: string;
  report: Pulse;
  tasks: Task[];
}) {
  if (!report.focus) return null;
  const { candidate, observation, failed, pending = [], history = [] } = report.focus;
  const task =
    candidate && tasks.find((t) => t.agent === 'growth' && !t.outside && t.key === candidate.key);
  const earlier = history.filter(
    (item) => item.task !== observation?.task || item.added !== observation.added,
  );
  const linked =
    observation && tasks.some((t) => t.id === observation.task && t.added === observation.added);
  const waiting = report.stale || report.issue || !report.current || !report.previous || failed;
  return (
    <div className="body">
      <h3>Search opportunities</h3>
      {waiting && (
        <p className="note problem">
          {failed
            ? 'Page and query refresh failed. Try again in Settings.'
            : 'Waiting for two complete, recent weeks of search data.'}
        </p>
      )}
      {candidate && (
        <>
          <p className="about">
            {candidate.key.endsWith('-expand')
              ? 'Expand an existing answer · page and search term clicks grew'
              : candidate.after.clicks * candidate.before.impressions <
                  candidate.before.clicks * candidate.after.impressions
                ? 'Refresh this page · search term CTR fell'
                : 'Refresh this page · page and search term clicks fell'}{' '}
            · two weeks through {candidate.end}, oldest first
          </p>
          <ChangeNumbers row={candidate} />
          {task ? (
            <a href={to(name, { on: 'task', id: task.id })}>
              Task {task.id} · {task.title}
            </a>
          ) : (
            !waiting && (
              <p className="hint">
                Set the matching live site hostname in project Settings for Beacon to inspect this
                page on its next run. Beacon looks for a specific gap before filing a task.
              </p>
            )
          )}
        </>
      )}
      {!candidate && !waiting && (
        <p className="hint">
          No new qualifying opportunity among the top 50 page and query pairs in both weeks.
        </p>
      )}
      {pending
        .filter((row) => row.target.key !== candidate?.key)
        .map((row) => (
          <p key={row.task} className="hint">
            Tracking {row.target.page} ·{' '}
            {tasks.some((t) => t.id === row.task && t.added === row.added) ? (
              <a href={to(name, { on: 'task', id: row.task })}>Task {row.task}</a>
            ) : (
              'Awaiting refresh'
            )}
          </p>
        ))}
      {observation && (
        <>
          <h3>
            After the {observation.kind} · {observation.event}
          </h3>
          {linked && (
            <a href={to(name, { on: 'task', id: observation.task })}>Task {observation.task}</a>
          )}
          {observation.result ? (
            <>
              <p className="note">
                Page · {clickChange(observation.result.pageBefore, observation.result.pageAfter)}.
                Search term · {clickChange(observation.result.before, observation.result.after)}.
              </p>
              <ChangeNumbers row={observation.result} />
              <p className="hint">
                Seven days before and after the {observation.kind}, excluding that day. Deployment
                timing and other changes can affect these results. This comparison cannot establish
                cause.
              </p>
            </>
          ) : (
            <p className="hint">
              {pending.some(
                (row) => row.task === observation.task && row.added === observation.added,
              ) ||
              (candidate && task?.id === observation.task)
                ? 'Waiting for seven finalized days after the change and both comparison periods.'
                : 'Insufficient data for a comparison.'}
            </p>
          )}
        </>
      )}
      {earlier.length > 0 && (
        <details className="shut">
          <summary>Earlier search results ({earlier.length})</summary>
          {earlier.map((item) => (
            <p className="note" key={item.added + item.task}>
              Task {item.task} · {item.kind} · {item.event} ·{' '}
              {item.result ? (
                <>
                  {item.result.page} · {clickChange(item.result.pageBefore, item.result.pageAfter)}
                </>
              ) : (
                'Insufficient data for a comparison.'
              )}
            </p>
          ))}
          <p className="hint">
            Page clicks in the weeks before and after each change. A merge may precede deployment.
            These comparisons cannot establish cause.
          </p>
        </details>
      )}
    </div>
  );
}

export function PulsePanel({
  name,
  settings = false,
  expand = false,
  tasks,
  onClicks,
}: {
  name: string;
  onClicks?: (clicks: number | null) => void;
  settings?: boolean;
  expand?: boolean;
  tasks?: Task[];
}) {
  const [report, setReport] = useState<Pulse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (busy) return;
    let live = true;
    const read = () =>
      void window.gritship.pulse
        .known(name)
        .then((result) => {
          if (!live) return;
          const report = result.report;
          onClicks?.(
            !result.error && report && !report.issue && !report.stale
              ? (report.current?.clicks ?? null)
              : null,
          );
          if (result.error) setError(result.error);
          else setReport(result.report);
        })
        .catch(() => {
          if (live) {
            onClicks?.(null);
            setError('Could not read Pulse.');
          }
        });
    read();
    const stop = looking(read);
    return () => {
      live = false;
      stop();
    };
  }, [name, busy, onClicks]);
  async function act(work: () => Promise<PulseResult>) {
    setBusy(true);
    setError(null);
    try {
      const result = await work();
      if (!result.error) setReport(result.report);
      setError(result.error);
      setConfirm(false);
    } catch {
      setError('Could not update Pulse. Try again.');
    } finally {
      setBusy(false);
    }
  }
  if (tasks && !settings && !report?.focus) return null;
  if (!settings && !report && !error) return null;
  return (
    <Panel
      title="Pulse · Organic search"
      right={!settings && <a href={to(name, { on: 'settings', tab: 'metrics' })}>Settings</a>}
    >
      {report && (!tasks || settings) && <SearchReading report={report} />}
      {report?.focus && tasks && <SearchWork name={name} report={report} tasks={tasks} />}
      {error && (
        <p className="body note problem" role="alert">
          {error}
        </p>
      )}
      {settings && (
        <div className="body">
          {!report ? (
            <details className="shut" open={expand}>
              <summary>Optional · Measure traffic from Google Search</summary>
              <form
                className="words"
                onSubmit={(event) => {
                  event.preventDefault();
                  const property = String(new FormData(event.currentTarget).get('property')).trim();
                  void act(() => window.gritship.pulse.connect(name, property));
                }}
              >
                <p className="hint">
                  Connect Google Search Console for weekly clicks, impressions, click-through rate
                  and average position. Pulse reads daily while Helm is on. By default, Beacon’s AI
                  receives a matching page URL and performance numbers. Signal can use a growing
                  page’s public URL to draft outreach. Scheduled sending requires a separate opt-in.
                  Search terms stay private. You can turn this off after connecting.
                </p>
                <details className="shut">
                  <summary>Set up read-only access</summary>
                  <p className="about">
                    Enable the Search Console API in Google Cloud. Create a dedicated service
                    account without project roles. In Search Console, add its email as a restricted
                    user of this property. Download its JSON key from Google Cloud.
                  </p>
                  <p className="about">
                    Choose the key below. GritShip saves an encrypted copy on this Mac using the
                    keychain. Secure the original file separately.
                  </p>
                </details>
                <label htmlFor="pulse-property">Search Console property</label>
                <input
                  id="pulse-property"
                  name="property"
                  required
                  maxLength={1024}
                  placeholder="sc-domain:example.com or https://example.com/"
                />
                <div className="row">
                  <button className="button primary" disabled={busy}>
                    {busy ? 'Connecting…' : 'Choose JSON key and connect'}
                  </button>
                </div>
              </form>
            </details>
          ) : (
            <>
              <form
                className="words"
                onSubmit={(event) => {
                  event.preventDefault();
                  const goal = new FormData(event.currentTarget).get('goal');
                  void act(() => window.gritship.pulse.goal(name, goal ? Number(goal) : null));
                }}
              >
                <label htmlFor="pulse-goal">Weekly click goal (leave blank to clear)</label>
                <input
                  id="pulse-goal"
                  key={report.goal ?? 'empty'}
                  defaultValue={report.goal ?? ''}
                  name="goal"
                  type="number"
                  min="1"
                  step="1"
                />
                <div className="row">
                  <button className="button" disabled={busy}>
                    Save goal
                  </button>
                  <button
                    type="button"
                    className="button"
                    disabled={busy}
                    onClick={() => void act(() => window.gritship.pulse.refresh(name))}
                  >
                    Refresh now
                  </button>
                  <button
                    type="button"
                    className="button"
                    disabled={busy}
                    onClick={() => setConfirm(!confirm)}
                  >
                    {confirm ? 'Cancel' : 'Disconnect'}
                  </button>
                </div>
              </form>
              <Switch
                title="Find opportunities for Beacon"
                label="Find opportunities for Beacon"
                on={!!report.focus}
                locked={busy}
                turn={(on) => void act(() => window.gritship.pulse.focus(name, on))}
                words="Compare search terms and pages on this Mac. Beacon gets the matching page URL and numbers. Signal can use the URL alone to draft outreach. Scheduled sending requires a separate opt-in. Eligible edits can run under existing autopilot settings. Turning this off clears the comparisons and leaves board tasks in place."
              />
              {report.focus && (
                <a href={to(name, { on: 'agent', who: 'beacon' })}>
                  See search opportunities in Beacon
                </a>
              )}
              <p className="hint" role="status">
                {busy
                  ? 'Updating Pulse…'
                  : 'Pulse refreshes daily when Helm runs. Search terms stay on this Mac and in Search Console.'}
              </p>
              {confirm && (
                <>
                  <p className="note">
                    Remove the saved key, goal and search totals from this Mac? Revoke the key
                    separately in Google Cloud.
                  </p>
                  <button
                    className="button"
                    disabled={busy}
                    onClick={() => void act(() => window.gritship.pulse.disconnect(name))}
                  >
                    Remove connection
                  </button>
                </>
              )}
            </>
          )}
        </div>
      )}
    </Panel>
  );
}
