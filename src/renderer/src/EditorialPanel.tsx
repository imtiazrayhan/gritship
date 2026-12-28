import { useEffect, useRef, useState } from 'react';
import type { Article, Editorial } from '../../shared/beacon';
import type { PageChange } from '../../shared/pulse';
import { Panel, More } from './Parts';
import { to } from './route';
import './editorial.css';

const size = 10;
const unlinked = (p: Article) => p.route !== '/' && !p.ambiguous && !p.incoming.length;
const date = (iso: string) =>
  new Date(iso + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export function filterArchive(pages: Article[], query: string, filter: string) {
  const term = query.trim().toLowerCase();
  const matches = pages.filter(
    (p) =>
      (filter === 'all' || (filter === 'unlinked' ? unlinked(p) : p.ambiguous)) &&
      [p.title, p.file, p.route].some((value) => value.toLowerCase().includes(term)),
  );
  // A link target must be on the first page even when its path is a common prefix.
  return term.startsWith('/')
    ? matches.sort((a, b) => Number(b.route === term) - Number(a.route === term))
    : matches;
}

function Archive({ pages }: { pages: Article[] }) {
  const [query, search] = useState('');
  const [filter, choose] = useState('all');
  const [offset, move] = useState(0);
  const matches = filterArchive(pages, query, filter);
  const start = offset < matches.length ? offset : 0;
  const [selected, select] = useState<string | null>(null);
  const target = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    target.current?.focus();
  }, [selected]);
  const links = (name: string, paths: string[]) => (
    <div className="article-links">
      <span className="hint">{name}</span>
      {paths.length ? (
        paths.map((route) => (
          <button
            type="button"
            key={route}
            onClick={() => {
              choose('all');
              search(route);
              move(0);
              select(route);
            }}
          >
            {route}
          </button>
        ))
      ) : (
        <span className="hint">None found</span>
      )}
    </div>
  );
  return (
    <>
      <div className="filters">
        <input
          type="search"
          value={query}
          aria-label="Search article archive"
          placeholder="Search titles, paths and files"
          onChange={(event) => {
            search(event.target.value);
            move(0);
            select(null);
          }}
        />
        <select
          aria-label="Filter article archive"
          value={filter}
          onChange={(event) => {
            choose(event.target.value);
            move(0);
            select(null);
          }}
        >
          <option value="all">All pages</option>
          <option value="unlinked">No incoming links</option>
          <option value="ambiguous">Overlapping routes</option>
        </select>
      </div>
      <p className="hint" aria-live="polite">
        {matches.length
          ? start + 1 + '–' + Math.min(start + size, matches.length) + ' of ' + matches.length
          : 'No matching pages'}
      </p>
      {matches.slice(start, start + size).map((p) => (
        <div className="article" key={p.file}>
          <button
            type="button"
            ref={selected === p.route ? target : null}
            aria-expanded={selected === p.file || selected === p.route}
            onClick={() => select(selected === p.file || selected === p.route ? null : p.file)}
          >
            <span>
              {p.title}
              <small>
                {p.route}
                {p.date && ' · ' + p.date}
              </small>
            </span>
            <span className="hint">
              {p.ambiguous
                ? 'Overlapping route'
                : p.incoming.length + ' in · ' + p.outgoing.length + ' out'}
            </span>
          </button>
          {(selected === p.file || selected === p.route) && (
            <div className="sources">
              <p>{p.file}</p>
              {p.ambiguous ? (
                <p className="hint">
                  Multiple files map to this path. Check routing before changing links.
                </p>
              ) : (
                <>
                  {links('Links from', p.incoming)}
                  {links('Links to', p.outgoing)}
                </>
              )}
            </div>
          )}
        </div>
      ))}
      {matches.length > size && (
        <div className="row">
          <button
            type="button"
            className="button"
            disabled={!start}
            onClick={() => move(start - size)}
          >
            Previous
          </button>
          <button
            type="button"
            className="button"
            disabled={start + size >= matches.length}
            onClick={() => move(start + size)}
          >
            Next
          </button>
        </div>
      )}
    </>
  );
}

function comparison({ before, after }: PageChange) {
  const ctr = (week: typeof before) => ((100 * week.clicks) / week.impressions).toFixed(1) + '%';
  return (
    'Clicks ' +
    before.clicks +
    ' → ' +
    after.clicks +
    ' · Impressions ' +
    before.impressions +
    ' → ' +
    after.impressions +
    ' · CTR ' +
    ctr(before) +
    ' → ' +
    ctr(after)
  );
}

export function EditorialReport({ report, name }: { report: Editorial; name: string }) {
  const { pages, weeks, partial, changes, results } = report;
  return (
    <div className="body editorial">
      <p className="hint">
        Suggested reviews for the next four weeks. Nothing is scheduled for publication.
      </p>
      {weeks.length === 0 && (
        <p className="note">
          No reviews suggested yet. Beacon leaves a week open when it has no clear lead.
        </p>
      )}
      {weeks.map((w) => (
        <div className="review-week" key={w.start}>
          <time dateTime={w.start}>{date(w.start)}</time>
          <div>
            {w.task ? (
              <a href={to(name, { on: 'task', id: w.task })}>
                #{w.task} · {w.title}
              </a>
            ) : (
              <strong>{w.title}</strong>
            )}
            <p className="hint">{w.why}</p>
            {w.file && <p className="hint">{w.file}</p>}
          </div>
        </div>
      ))}
      <More
        title={
          'Article archive · ' +
          pages.length +
          (pages.length === 1 ? ' page · ' : ' pages · ') +
          pages.filter(unlinked).length +
          ' without incoming links'
        }
      >
        <p className="hint">
          From the local clone. Paths are inferred, dates come from page metadata and generated
          links may be missing. Verify on the site before editing.
        </p>
        {partial && (
          <p className="note problem">
            Partial scan. Some files were unavailable or exceeded the scan limits.
          </p>
        )}
        {pages.length ? (
          <Archive pages={pages} />
        ) : (
          <p className="note">No readable pages found in the supported site and content folders.</p>
        )}
      </More>
      <More
        title={
          'Search changes · ' +
          changes.length +
          (changes.length === 1 ? ' page · ' : ' pages · ') +
          results.length +
          (results.length === 1 ? ' release comparison' : ' release comparisons')
        }
      >
        {changes.length ? (
          <>
            <p className="hint">
              Two complete weeks through {changes[0]!.end}, earlier week first. Pulse compares pages
              in both weekly samples.
            </p>
            {changes.map((row) => (
              <p key={row.page}>
                {new URL(row.page).pathname}
                <br />
                <span className="hint">{comparison(row)}</span>
              </p>
            ))}
          </>
        ) : (
          <p className="hint">
            No recent changes met the threshold. Page comparisons need a matching live URL, Pulse
            search detail and two complete weeks.
          </p>
        )}
        {results.length > 0 && (
          <p className="hint">
            Weeks before and after confirmed releases. Other factors can also affect traffic.
          </p>
        )}
        {results.map((row) => (
          <p key={row.task}>
            <a href={to(name, { on: 'task', id: row.task })}>Task {row.task}</a> · {row.event} ·{' '}
            {new URL(row.page).pathname}
            <br />
            <span className="hint">{comparison(row)}</span>
          </p>
        ))}
      </More>
    </div>
  );
}

export function EditorialPanel({ name, last }: { name: string; last?: string }) {
  const [revision, refresh] = useState(0);
  const [state, set] = useState<{ last?: string; revision: number; report: Editorial | null }>();
  const pending = state?.revision !== revision || state.last !== last;
  useEffect(() => {
    let current = true;
    void window.gritship.beacon
      .editorial(name)
      .catch(() => null)
      .then((report) => {
        if (current) set({ last, revision, report });
      });
    return () => {
      current = false;
    };
  }, [name, last, revision]);
  return (
    <Panel
      title="Editorial calendar"
      right={
        <button
          type="button"
          className="button"
          disabled={pending}
          onClick={() => refresh((n) => n + 1)}
        >
          Refresh archive
        </button>
      }
    >
      {pending ? (
        <p className="body note" role="status">
          Reading the local archive…
        </p>
      ) : state.report ? (
        <EditorialReport name={name} report={state.report} />
      ) : (
        <p className="body note problem" role="alert">
          Could not read this archive. Check the local clone and project type.
        </p>
      )}
    </Panel>
  );
}
