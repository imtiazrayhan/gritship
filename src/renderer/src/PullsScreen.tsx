import { useEffect, useRef, useState } from 'react';
import type { Entry, Mode, Policy, Request, Sentinel } from '../../shared/sentinel';
import { Criteria } from './Evidence';
import { looking, type Screen } from './desk';
import { Badge, Head, Panel, Switch } from './Parts';
import { to } from './route';
import './pulls.css';

const modes: Record<Mode, string> = {
  off: 'Off',
  review: 'Review only',
  assisted: 'Assisted',
  autonomous: 'Autonomous',
};
const help: Record<Mode, string> = {
  off: 'Turn on review to see open pull requests from people, bots and GritShip. Sentinel sends PR text and diffs to your AI tool. For verified task PRs it can include short excerpts from committed files.',
  review: 'Sentinel reviews open PRs. Merges and corrections stay on GitHub.',
  assisted:
    'Sentinel reviews open PRs. You decide when to recheck, update, request a fix or merge a reviewed commit.',
  autonomous:
    'Sentinel can recheck proposed merges, ask Forge or Beacon for fixes and merge eligible GritShip PRs. Outside contributions need your approval. So do sensitive changes, unless the project is fully autonomous.',
};

type Command = Policy | Request | 'refresh' | { page: number };
type Controls = { name: string; send: (cmd: Command) => void; locked: boolean };

const status = (pr: Entry) => {
  if (pr.held) return 'On hold';
  if (pr.draft) return 'Draft';
  if (pr.next === 'verify') return 'Queued';
  if (pr.canFix || pr.review?.findings.length) return 'Needs fixes';
  if (!pr.review && !pr.problem) return 'Queued';
  if (pr.needsChecks && pr.canRecheck) return 'Blocked';
  if (pr.blockers.length) return 'Blocked';
  return 'Ready';
};

function Pull({
  name,
  pr,
  mode,
  send,
  locked,
  preview,
  finishVerified,
}: Controls & {
  pr: Entry;
  mode: Mode;
  preview?: Sentinel['previewFix'];
  finishVerified?: boolean;
}) {
  const { number, head, base, target, review, task } = pr;
  const request = (action: Request['action']) => send({ number, head, base, target, action });
  const write = mode === 'assisted' || mode === 'autonomous';
  const ready = status(pr) === 'Ready';
  const fix = mode === 'autonomous' && !pr.held && !pr.draft && pr.proposal;
  const patch = fix && preview?.number === number && preview.tree === fix.tree && preview.patch;
  return (
    <article className="pull">
      <div className="pull-title">
        <h3>
          <button type="button" className="pull-link" onClick={() => send({ page: number })}>
            #{number}
          </button>{' '}
          {pr.title}
        </h3>
        <Badge
          tone={ready ? 'blue' : pr.held || pr.draft || (!review && !pr.problem) ? 'grey' : 'amber'}
        >
          {status(pr)}
        </Badge>
      </div>
      <p className="hint">
        {pr.author} · {pr.fork ? 'Fork · ' : ''}
        {pr.branch} → {target} · <code title={head}>{head.slice(0, 8)}</code> · {pr.files}{' '}
        {pr.files === 1 ? 'file' : 'files'} (+{pr.additions} −{pr.deletions})
        {task && (
          <>
            {' '}
            · <a href={to(name, { on: 'task', id: task.id })}>Task #{task.id}</a>
          </>
        )}
      </p>
      <p className="pull-checks">
        CI{' '}
        {pr.ciUnavailable === 'billing'
          ? 'unavailable (GitHub billing)'
          : pr.ciUnavailable === 'absent'
            ? 'unavailable (no checks reported)'
            : pr.ci}{' '}
        · GitHub review{' '}
        {pr.approval === 'none'
          ? 'not required'
          : pr.approval === 'changes'
            ? 'requested changes'
            : pr.approval}{' '}
        · Merge {pr.ciUnavailable === 'billing' ? 'unstable' : pr.merge}
        {pr.rechecked && ' · Local checks passed against ' + base.slice(0, 8)}
      </p>
      {mode === 'autonomous' && pr.managed === 'existing' && task && (
        <p className="hint">
          {pr.recovered
            ? 'Verified from ' +
              (task.worker === 'forge' ? 'Forge' : 'Beacon') +
              '’s saved push and reviewed files.'
            : 'Existing PR verified from ' +
              (task.worker === 'forge' ? 'Forge' : 'Beacon') +
              '’s activity.'}
        </p>
      )}
      {mode === 'autonomous' && pr.automaticFix && (
        <p className="hint">Sentinel can fix this branch even with automatic merging off.</p>
      )}
      {pr.focused === 'passed' && (
        <p className="hint">Focused tests passed. The full checks still need to pass.</p>
      )}
      {pr.focused === 'failed' && (
        <p className="hint">Focused tests did not pass. You can retry them.</p>
      )}
      {review && (
        <div className="pull-review">
          <p>
            <strong>Sentinel</strong> · {review.summary}
          </p>
          <Criteria rows={review.criteria} />
          {review.findings.length > 0 && (
            <ol>
              {review.findings.map((finding, index) => (
                <li key={index}>{finding}</li>
              ))}
            </ol>
          )}
        </div>
      )}
      {pr.blockers.length > 0 && <p className="note problem">{pr.blockers.join(' ')}</p>}
      {write && pr.manual.length > 0 && <p className="hint">{pr.manual.join(' ')}</p>}
      {fix && (
        <div className="pull-review">
          <p>
            A test fix in <code>{fix.file}</code> passed checks
            {fix.manual === 'review'
              ? '. Please review it before publishing.'
              : ' and a second review.'}{' '}
            {pr.next === 'publish'
              ? finishVerified
                ? 'Sentinel will publish the tested fix, then verify the whole PR before merging.'
                : 'Sentinel will publish it after verifying the branch again. You decide whether to merge.'
              : fix.manual === 'attempted'
                ? 'Publication was not confirmed. Check GitHub before retrying.'
                : 'It’s saved locally.'}
          </p>
          {patch && (
            <pre className="pull-patch" tabIndex={0}>
              {patch}
            </pre>
          )}
          <div className="row">
            <button
              className="button primary"
              disabled={locked}
              onClick={() =>
                send({
                  number,
                  head,
                  base,
                  target,
                  tree: fix.tree,
                  action: patch ? 'publishFix' : 'inspectFix',
                })
              }
            >
              {patch ? 'Publish fix to ' + pr.branch : 'Review tested fix'}
            </button>
            {patch && <span className="hint">This adds one commit and leaves the PR open.</span>}
          </div>
        </div>
      )}
      <div className="row">
        {write && pr.canRecheck && (
          <button className="button primary" disabled={locked} onClick={() => request('recheck')}>
            {pr.focused === 'ready' || pr.focused === 'failed'
              ? 'Run focused tests'
              : 'Recheck proposed merge'}
          </button>
        )}
        {write && pr.canUpdate && (
          <button className="button primary" disabled={locked} onClick={() => request('update')}>
            Update branch
          </button>
        )}
        {write && ready && (
          <button
            className="button primary"
            disabled={locked}
            onClick={() => request('merge')}
            title={`${pr.method} ${head} into ${target}`}
          >
            {pr.method === 'squash'
              ? 'Squash and merge'
              : pr.method === 'rebase'
                ? 'Rebase and merge'
                : 'Merge reviewed commit'}
          </button>
        )}
        {write && pr.canFix && task && (
          <button className="button primary" disabled={locked} onClick={() => request('fix')}>
            Send to {task.worker === 'beacon' ? 'Beacon' : 'Forge'} for fixes
          </button>
        )}
        {!pr.held && !pr.draft && (
          <button className="button" disabled={locked} onClick={() => request('review')}>
            {review ? 'Review again' : pr.problem ? 'Retry review' : 'Review now'}
          </button>
        )}
        <button
          className="button"
          disabled={locked}
          onClick={() => request(pr.held ? 'resume' : 'hold')}
        >
          {pr.held ? 'Resume' : 'Hold'}
        </button>
        <button className="button" onClick={() => send({ page: number })}>
          View on GitHub ↗
        </button>
      </div>
    </article>
  );
}

interface Props {
  review?: number;
  name: string;
  report: Sentinel;
  helm: boolean;
  pause?: string;
  workers?: { forge: boolean; beacon: boolean };
  deploy: boolean;
  routedGrant?: boolean;
  liveScript?: boolean;
  send: Controls['send'];
  pending?: string;
  stop: () => void;
}

const filters = ['All', 'Ready', 'Needs fixes', 'Blocked', 'Queued', 'On hold', 'Draft'] as const;
const queues = ['Sentinel can continue', 'Needs you', 'Waiting'] as const;

function recovery(pulls: Entry[]) {
  const affected = pulls.filter((pr) => pr.canRecheck || pr.rechecked !== undefined);
  if (!affected.length) return;
  const ready = affected.filter(
    (pr) => !pr.canUpdate && !pr.canRecheck && status(pr) === 'Ready',
  ).length;
  const pending = affected.filter((pr) => pr.next !== 'verify');
  const verify = affected.length - pending.length;
  const update = pending.filter((pr) => !pr.canRecheck && pr.canUpdate).length;
  const check = pending.filter((pr) => pr.canRecheck).length;
  const waiting = pending.length - ready - update - check;
  return [
    affected.length === 1 ? '1 affected PR' : affected.length + ' affected PRs',
    ready + ' ready to merge',
    verify && verify + ' to verify',
    update && update + ' to update',
    check && check + ' to recheck',
    waiting && waiting + ' still blocked',
  ]
    .filter(Boolean)
    .join(' · ');
}

export function PullsView({
  review,
  name,
  report,
  helm,
  pause,
  workers,
  deploy,
  routedGrant,
  liveScript,
  send,
  pending,
  stop,
}: Props) {
  const { pulls, history, busy, mode, requirePull, github } = report;
  const [filter, choose] = useState<string>('All');
  const [historyOpen, showHistory] = useState(false);
  const working = busy || pending;
  const enabled = github && mode !== 'off';
  const queue = (pr: Entry) => {
    if (pr.next === 'owner') return 'Needs you';
    if (
      !helm ||
      pause ||
      !pr.next ||
      pr.next === 'wait' ||
      ((pr.next === 'prepare' || pr.next === 'publish' || (pr.next === 'verify' && !pr.task)) &&
        workers &&
        !workers.forge) ||
      (pr.next !== 'review' &&
        pr.next !== 'close' &&
        pr.task &&
        workers &&
        !workers[pr.task.worker])
    )
      return 'Waiting';
    return 'Sentinel can continue';
  };
  const showing = !enabled && queues.some((item) => item === filter) ? 'All' : filter;
  const rows =
    showing === 'All'
      ? pulls
      : pulls.filter((item) => status(item) === showing || queue(item) === showing);
  const summary = recovery(pulls);
  const billing = pulls.filter((pr) => pr.ciUnavailable === 'billing').length;
  const locked = !!working || !enabled;
  if (review) {
    const pr = pulls.find((one) => one.number === review);
    return (
      <>
        <Head
          title={'Pull request #' + review}
          back={{ href: to(name, { on: 'pulls' }), text: 'All pull requests' }}
          sub={report.at ? 'Last checked ' + new Date(report.at).toLocaleString() : undefined}
        >
          <a className="button" href={to(name, { on: 'overview' })}>
            Today
          </a>
        </Head>
        {report.error && <p className="note problem">{report.error}</p>}
        {pr ? (
          <Panel title="Review">
            <Pull
              preview={report.previewFix}
              finishVerified={report.finishVerified}
              {...{ name, pr, mode, send, locked }}
            />
          </Panel>
        ) : (
          <p>
            This pull request is missing from the latest report. Check the full list for updates.
          </p>
        )}
        <a className="button" href={to(name, { on: 'pulls' })}>
          All pull requests and settings
        </a>
      </>
    );
  }
  return (
    <>
      <Head
        title="Pull requests"
        sub={
          report.at
            ? 'Last checked ' + new Date(report.at).toLocaleString()
            : 'Review and merge changes with Sentinel.'
        }
      >
        {working && working !== 'Saving settings' ? (
          <button className="button" onClick={stop}>
            Stop project
          </button>
        ) : (
          <button className="button primary" disabled={locked} onClick={() => send('refresh')}>
            Refresh &amp; review
          </button>
        )}
      </Head>
      <Panel
        title="Sentinel"
        right={
          <select
            aria-label="Sentinel mode"
            value={mode}
            disabled={!!pending}
            onChange={(e) => send({ mode: e.target.value as Mode, requirePull })}
          >
            {Object.entries(modes).map(([key, title]) => (
              <option value={key} key={key}>
                {title}
              </option>
            ))}
          </select>
        }
      >
        <div className="body">
          <p>{help[mode]}</p>
          {!requirePull && deploy && (
            <p className="note problem">
              Auto-deploy can still release directly. Turn on Require pull requests to review every
              change here.
            </p>
          )}
          {!github && (
            <p className="note problem">
              Enable GitHub in{' '}
              <a href={to(name, { on: 'settings', tab: 'connections' })}>Mail &amp; services</a> to
              start reviewing PRs.
            </p>
          )}
          {enabled && !helm && (
            <p className="hint">
              <a href={to(name, { on: 'agent', who: 'helm' })}>Helm</a> is off. Use Refresh &amp;
              review for a manual check.
            </p>
          )}
          {enabled && helm && pause && (
            <p role="status" className="hint">
              Sentinel is paused. {pause}
            </p>
          )}
          {enabled && helm && !pause && (
            <p className="hint">
              Sentinel checks GitHub every five minutes. While it can make progress, it continues in
              small batches without waiting for Helm’s next round.
            </p>
          )}
          {mode === 'autonomous' && (
            <p className="hint">
              Enabled agents can fix their own PRs even with auto-deploy off. Sentinel checks older
              PRs against the activity log and verifies the proposed merge before automatic release.
              A live test script requires your decision.{' '}
              {deploy &&
                !liveScript &&
                !requirePull &&
                routedGrant &&
                'Sentinel can still merge eligible routed PRs under your existing release permission.'}
              {(!deploy || liveScript || (!requirePull && !routedGrant)) && (
                <>
                  Automatic merging is paused. Review{' '}
                  <a href={to(name, { on: 'agent', who: 'forge' })}>auto-deploy</a> and PR routing.
                </>
              )}
            </p>
          )}
        </div>
        <Switch
          label="Require pull requests"
          title="Require pull requests"
          on={requirePull}
          locked={!!pending}
          turn={(on) => send({ mode, requirePull: on, repairForReview: report.repairForReview })}
          words="Route Forge and Beacon changes through PRs, including manual branch pushes. This prevents direct releases to the default branch."
        />
        {mode === 'autonomous' && (
          <Switch
            label="Repair PRs that need my review"
            title="Repair PRs that need my review"
            on={report.repairForReview === true}
            locked={!!pending}
            turn={(on) => send({ mode, requirePull, repairForReview: on })}
            words={
              'Let Forge and Beacon push tested fixes to their own PRs, including older work Sentinel can verify. ' +
              (report.finishRepairs
                ? 'You still decide on sensitive changes, unless the project is fully autonomous.'
                : 'You still approve the merge. For separately opened asset repairs, you also approve publishing a tested fix.')
            }
          />
        )}
        {mode === 'autonomous' && requirePull && report.repairForReview && (
          <Switch
            label={report.finishVerified ? 'Finish verified repairs' : 'Finish low-risk repairs'}
            title={report.finishVerified ? 'Finish verified repairs' : 'Finish low-risk repairs'}
            on={report.finishRepairs === true}
            locked={!!pending}
            turn={(on) => send({ mode, requirePull, repairForReview: true, finishRepairs: on })}
            words={
              report.finishVerified
                ? 'Sentinel can merge repairs of any size that match saved GritShip work, including separately opened PRs. Fresh checks, independent review, auto-deploy and required GitHub approvals still apply.'
                : 'Allow Sentinel to merge verified test or documentation repairs in one file, up to 80 changed lines. Auto-deploy, checks, reviews and GitHub approvals still apply. For separately opened asset repairs that exactly match saved work, Sentinel may publish tested additions to one test file. You decide whether to merge.'
            }
          />
        )}
        {report.finishRepairs && (
          <label>
            Automatic repair merges{' '}
            <select
              disabled={!!pending}
              value={report.localChecks ? 'local' : report.finishVerified ? 'verified' : 'limited'}
              onChange={(event) =>
                send({
                  mode,
                  requirePull,
                  repairForReview: true,
                  finishRepairs: true,
                  finishVerified:
                    event.target.value === 'verified' || event.target.value === 'local',
                  localChecks: event.target.value === 'local',
                })
              }
            >
              <option value="limited">Small test and documentation repairs</option>
              <option value="verified">All verified GritShip repairs</option>
              <option value="local">Allow local checks when CI is unavailable</option>
            </select>
          </label>
        )}
        {report.localChecks && (
          <p className="hint">
            All verified repairs can merge if GitHub reports no checks or billing prevented optional
            jobs from starting. Local tests and independent review must pass. Pending or failed
            checks and required approvals still block merging.
          </p>
        )}
      </Panel>
      {working && (
        <p role="status" className="hint">
          {working}…
        </p>
      )}
      {report.error && (
        <p role="alert" className="note problem">
          {report.error}
        </p>
      )}
      {billing > 0 && !historyOpen && (
        <p className="note problem">
          GitHub billing prevented checks from starting on {billing} pull{' '}
          {billing === 1 ? 'request' : 'requests'}. Check the repository owner’s payment status and
          Actions spending limit in GitHub.
        </p>
      )}
      {(report.at || enabled || history.length > 0) && (
        <Panel label="Pull request queue">
          <div className="pull-nav">
            <div className="row">
              <button
                className="button"
                aria-pressed={!historyOpen}
                onClick={() => showHistory(false)}
              >
                Open · {pulls.length}
              </button>
              <button
                className="button"
                aria-pressed={historyOpen}
                onClick={() => showHistory(true)}
              >
                History
              </button>
            </div>
            {!historyOpen && pulls.length > 0 && (
              <select
                aria-label="Filter pull requests"
                value={showing}
                onChange={(e) => choose(e.target.value)}
              >
                {[...filters, ...(enabled ? queues : [])].map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
            )}
          </div>
          {!historyOpen && enabled && pulls.length > 0 && (
            <div className="pull-nav" role="group" aria-label="Who acts next">
              {queues.map((item) => (
                <button
                  type="button"
                  key={item}
                  className="button"
                  aria-pressed={showing === item}
                  onClick={() => choose(showing === item ? 'All' : item)}
                >
                  {item} · {pulls.filter((p) => queue(p) === item).length}
                </button>
              ))}
            </div>
          )}
          {!historyOpen && summary && <p className="body hint">{summary}</p>}
          {historyOpen ? (
            history.length ? (
              history.map((item, i) => (
                <div className="pull" key={i}>
                  <p>
                    <button
                      type="button"
                      className="pull-link"
                      onClick={() => send({ page: item.number })}
                    >
                      #{item.number}
                    </button>{' '}
                    {item.what}
                  </p>
                  {item.review && (
                    <div className="pull-review">
                      <p>{item.review.summary}</p>
                      <Criteria rows={item.review.criteria} />
                      {item.review.findings.length > 0 && (
                        <ol>
                          {item.review.findings.map((finding, n) => (
                            <li key={n}>{finding}</li>
                          ))}
                        </ol>
                      )}
                    </div>
                  )}
                  <p className="hint">
                    {new Date(item.at).toLocaleString()} · <code>{item.head.slice(0, 8)}</code> →{' '}
                    {item.target}
                    {item.commit && (
                      <>
                        {' '}
                        · <code>{item.commit.slice(0, 8)}</code> ·{' '}
                        {item.confirmed ? 'Deployment confirmed' : 'Deployment unconfirmed'}
                      </>
                    )}
                  </p>
                </div>
              ))
            ) : (
              <p className="body hint">Review and merge decisions will appear here.</p>
            )
          ) : rows.length ? (
            rows.map((pr) => (
              <Pull
                key={pr.number}
                preview={report.previewFix}
                finishVerified={report.finishVerified}
                {...{ name, pr, mode, send, locked }}
              />
            ))
          ) : (
            <p className="body hint">
              {pulls.length
                ? 'No pull requests match this filter.'
                : report.at
                  ? 'No open pull requests.'
                  : working
                    ? 'Looking for open pull requests…'
                    : 'Choose Refresh & review to check GitHub now.'}
            </p>
          )}
        </Panel>
      )}
    </>
  );
}

export function PullsScreen({ desk, state, review }: Screen & { review?: number }) {
  const { name, repo } = desk.project;
  const helm = state.facts.helm;
  const pause = helm?.rests
    ? 'Quiet hours are in effect.'
    : helm?.strain
      ? 'Waiting for the Mac to be ready.'
      : helm?.saves || helm?.forge.saves
        ? 'Waiting for the weekly AI limit to reset.'
        : undefined;
  const [report, show] = useState<Sentinel>();
  const [pending, setPending] = useState<string>();
  const [failure, fail] = useState('');
  const version = useRef(0);
  const running = useRef(false);
  useEffect(() => {
    if (!repo) return;
    async function poll() {
      if (running.current) return;
      const start = ++version.current;
      try {
        const next = await window.gritship.sentinel.known(name);
        if (start === version.current) {
          show((previous) => {
            const preview = previous?.previewFix;
            return preview &&
              next.pulls.some(
                (p) => p.number === preview.number && p.proposal?.tree === preview.tree,
              )
              ? { ...next, previewFix: preview }
              : next;
          });
          fail('');
        }
      } catch {
        if (start === version.current) fail('Could not load Sentinel. Retrying…');
      }
    }
    void poll();
    const stop = looking(() => void poll());
    return () => {
      version.current++;
      stop();
    };
  }, [name, repo]);
  async function send(command: Command) {
    const api = window.gritship.sentinel;
    if (typeof command === 'object' && 'page' in command) {
      if (!(await api.page(name, command.page).catch(() => false))) fail('Could not open GitHub.');
      return;
    }
    if (running.current) return;
    const start = ++version.current;
    running.current = true;
    fail('');
    setPending(
      command === 'refresh'
        ? 'Checking GitHub'
        : 'mode' in command
          ? 'Saving settings'
          : 'Updating #' + command.number,
    );
    try {
      const next = await (command === 'refresh'
        ? api.refresh(name)
        : 'mode' in command
          ? api.configure(name, command)
          : api.act(name, command));
      if (start === version.current) show(next);
    } catch {
      if (start === version.current)
        fail('Could not confirm the operation. Check the PR on GitHub before retrying.');
    } finally {
      running.current = false;
      if (start === version.current) setPending(undefined);
    }
  }
  return (
    <>
      {!report && (
        <Head
          title="Pull requests"
          sub={repo ? 'Loading Sentinel…' : 'Add a GitHub repository to review pull requests.'}
        />
      )}
      {failure && (
        <p role="alert" className="note problem">
          {failure}
        </p>
      )}
      {report && (
        <PullsView
          review={review}
          name={name}
          report={report}
          pending={pending}
          send={send}
          stop={desk.acts.stop}
          helm={!!helm?.on}
          pause={pause}
          workers={{
            forge: !!helm?.forge.on && !helm.forge.stopped,
            beacon: !!helm?.content?.on && !helm.content.stopped,
          }}
          deploy={!!state.facts.release?.on}
          routedGrant={!!helm?.autonomy && !helm.autonomy.delivery}
          liveScript={!!state.facts.release?.script}
        />
      )}
    </>
  );
}
