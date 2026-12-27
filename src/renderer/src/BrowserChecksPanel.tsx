import { useEffect, useRef, useState } from 'react';
import type { BrowserActions, BrowserChecks, PageCheck, Run, Visit } from '../../shared/journey';
import { looking } from './desk';
import { Panel, Switch } from './Parts';
import { to } from './route';

type Props = { name: string; compact?: boolean };
type Action = 'run' | boolean;

function incomplete(visit: Extract<Visit, { ok: false }>) {
  const reason = {
    blocked: 'blocked',
    timeout: 'timed out',
    network: 'network error',
    status: visit.status ? 'HTTP ' + visit.status : 'HTTP error',
    unavailable: 'browser unavailable',
  };
  return 'Incomplete · ' + reason[visit.why];
}

function counts(page: PageCheck) {
  return [
    page.blank && 'Looks blank',
    page.overflow && 'Horizontal overflow',
    page.unnamed + ' unnamed',
    page.unreachable + ' outside tab order',
    page.fields + (page.fields === 1 ? ' field' : ' fields'),
    page.forms + (page.forms === 1 ? ' form' : ' forms'),
  ]
    .filter(Boolean)
    .join(' · ');
}

function VisitDetails({ visit }: { visit: Visit }) {
  if (!visit.ok) return <p className="note problem">{incomplete(visit)}</p>;
  return (
    <dl className="pairs">
      <div>
        <dt>Desktop</dt>
        <dd>{counts(visit.desktop)}</dd>
      </div>
      <div>
        <dt>Narrow (390px)</dt>
        <dd>{counts(visit.mobile)}</dd>
      </div>
    </dl>
  );
}

function stamp(run: Run) {
  return (
    new Date(run.at).toLocaleString() +
    (run.afterRelease === undefined ? '' : ' · After release #' + run.afterRelease)
  );
}

function Results({
  latest,
  previous,
  compact,
}: {
  latest: Run;
  previous?: Run;
  compact?: boolean;
}) {
  const { home, next } = latest.result;
  const prior = previous?.result.next;
  const missing = home.ok
    ? 'Incomplete · No eligible next link found.'
    : 'Destination not checked.';
  if (compact) {
    const summary = (visit: Visit) => {
      if (!visit.ok) return incomplete(visit);
      const hints = [visit.desktop, visit.mobile].some(
        (p) => p.blank || p.overflow || p.unnamed || p.unreachable,
      );
      return hints ? 'Review layout or controls' : 'Rendered';
    };
    return (
      <>
        <p className="hint">{stamp(latest)}</p>
        <p className="note">Landing page · {summary(home)}</p>
        <p className="note">{next ? '/' + next.route + ' · ' + summary(next.visit) : missing}</p>
      </>
    );
  }
  return (
    <>
      <p className="hint">Latest · {stamp(latest)}</p>
      <h3>Landing page</h3>
      <VisitDetails visit={home} />
      {previous && (
        <>
          <p className="hint">Previous · {stamp(previous)}</p>
          <VisitDetails visit={previous.result.home} />
        </>
      )}
      {next ? (
        <>
          <h3>Latest destination · /{next.route}</h3>
          <VisitDetails visit={next.visit} />
          {prior?.route === next.route && previous ? (
            <>
              <p className="hint">Previous · {stamp(previous)}</p>
              <VisitDetails visit={prior.visit} />
            </>
          ) : (
            <p className="hint">No previous result for this path to compare.</p>
          )}
        </>
      ) : (
        <p className="note">{missing}</p>
      )}
      <p className="hint">
        These observations are hints. Counts flag interactive controls without an accessible name or
        excluded from the keyboard tab order. Release timing alone cannot explain a change.
      </p>
    </>
  );
}

export function BrowserChecksView({
  name,
  compact,
  report,
  pending,
  act,
}: Props & {
  report: BrowserChecks;
  pending?: Action;
  act: (action: Action) => void;
}) {
  const { available, enabled, busy, latest, previous, error } = report;
  if (!available && !error) return null;
  if (compact && (!available || !enabled || !latest)) return null;
  const locked = busy || pending !== undefined;
  return (
    <Panel
      title="Browser checks"
      right={
        compact ? (
          <a href={to(name, { on: 'agent', who: 'radar' })}>View in Radar</a>
        ) : (
          available && (
            <button
              type="button"
              className="button"
              disabled={locked || !enabled}
              onClick={() => act('run')}
            >
              Run without AI
            </button>
          )
        )
      }
    >
      <div className="body">
        {error && (
          <p role="alert" className="note problem">
            {error}
          </p>
        )}
        {available && locked && (
          <p role="status" className="hint">
            {typeof pending === 'boolean' ? 'Updating browser checks…' : 'Checking pages…'}
          </p>
        )}
        {available && latest && <Results latest={latest} previous={previous} compact={compact} />}
        {available && !latest && !locked && <p className="hint">No browser checks yet.</p>}
      </div>
      {available && !compact && (
        <Switch
          title="Check public pages"
          label="Browser checks"
          on={enabled}
          locked={locked}
          turn={act}
          words="On by default. The browser renders your landing page, then opens one linked public page on the same origin by direct navigation. It never signs in or submits forms."
        />
      )}
    </Panel>
  );
}

const empty: BrowserChecks = { available: false, enabled: true, busy: false };

export function watchChecks(
  name: string,
  api: BrowserActions,
  show: (report: BrowserChecks, pending?: Action) => void,
) {
  let report = empty;
  let version = 0;
  let changing = false;
  let reading = false;
  let live = true;

  async function refresh(action?: Action) {
    if (!live || changing) return;
    if (action === undefined) {
      if (reading) return;
      reading = true;
    } else {
      if (!report.available || report.busy || (action === 'run' && !report.enabled)) return;
      // Discard any poll that began before this action.
      version++;
      changing = true;
      show({ ...report, error: undefined }, action);
    }
    const start = version;
    let result: BrowserChecks;
    try {
      if (action === undefined) result = await api.known(name);
      else if (action === 'run') result = await api.run(name);
      else result = await api.turn(name, action);
    } catch {
      result = {
        ...report,
        error:
          action === undefined
            ? 'Could not read browser checks. Retrying…'
            : 'Could not update browser checks. Try again.',
      };
    } finally {
      if (action === undefined) reading = false;
      else changing = false;
    }
    if (live && start === version) {
      report = result;
      show(report);
    }
  }
  void refresh();
  const stop = looking(() => void refresh());
  return {
    refresh,
    close() {
      live = false;
      stop();
    },
  };
}

function ProjectChecks(props: Props) {
  const { name } = props;
  const [state, setState] = useState<{ report: BrowserChecks; pending?: Action }>({
    report: empty,
  });
  const watch = useRef<ReturnType<typeof watchChecks> | null>(null);
  useEffect(() => {
    const api = window.gritship.browserChecks;
    const current = watchChecks(name, api, (report, pending) => setState({ report, pending }));
    watch.current = current;
    return current.close;
  }, [name]);
  return (
    <BrowserChecksView
      {...props}
      {...state}
      act={(action) => void watch.current?.refresh(action)}
    />
  );
}

export function BrowserChecksPanel(props: Props) {
  return <ProjectChecks key={props.name} {...props} />;
}
