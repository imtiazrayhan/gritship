import { useState } from 'react';
import type { Screen } from './desk';
import './drafts.css';
import { Badge, Columns, Head, Panel, Rows, Said, Tabs, Two } from './Parts';
import { Letter, Preface } from './Reach';
import { DRAFTS, to } from './route';
import { asks, fresh, keep, none, reason, split, titled, whom, type Held } from './signaling';

const VIEWS = { waiting: 'Waiting for you', sent: 'Sent', dismissed: 'Dismissed' };

/**
 * The drafts of Signal, and one of them open. `tab` is the view that is open. `id` is the draft,
 * or null for the first one of the tab. Project.tsx gives null also for a draft that is gone.
 */
export function DraftsScreen({
  desk,
  state,
  tab,
  id,
}: Screen & { tab: (typeof DRAFTS)[number]; id: number | null }) {
  const { acts, project } = desk;
  const { signal, mail } = state.facts;
  const drafts = signal?.drafts ?? [];
  const ran = signal?.last ?? null;
  const { waiting, closed } = split(drafts);
  const listed = tab === 'waiting' ? waiting : closed.filter((draft) => draft.closed?.as === tab);

  const [last, setLast] = useState<Held>({ at: '', id: null });
  const held = keep(last, { at: `${tab}/${id}`, id }, drafts, listed);
  if (held !== last) setLast(held);
  const open = drafts.find((draft) => draft.id === held.id);
  // The one below the open draft, and after the last one the first.
  const nextWaiting =
    tab === 'waiting' && open
      ? (waiting.find((one) => one.id < open.id) ?? waiting.find((one) => one.id !== open.id))
      : undefined;

  const undone = state.said.draft;
  const other = undone && drafts.find((draft) => draft.id === undone.at && draft !== open);
  // Once the drafts are there, the screen of Signal says how a run ended.
  const fault = signal ? undefined : state.said.signal;
  const refused = undone ? (other ? `${titled(other)}: ${undone.text}` : undone.text) : fault;
  const list = (
    <>
      <Panel label="Drafts">
        {listed.length > 0 ? (
          <Rows
            // Another view begins with its first rows.
            key={tab}
            head={['Person', 'Asks for']}
            cols="minmax(0, 1fr) 80px"
            narrow={{ cols: 'minmax(0, 1fr)', hide: [1] }}
            // So all that can wait are there without a press.
            first={signal?.limits.waiting}
            items={listed.map((draft) => ({
              key: draft.id,
              href: to(project.name, { on: 'drafts', tab, id: draft.id }),
              on: draft === open,
              cells: [
                <Two
                  title={
                    <>
                      {whom(draft)}
                      {!draft.closed && fresh(draft, ran) && <Badge tone="blue">New</Badge>}
                    </>
                  }
                  sub={draft.name && draft.site}
                />,
                asks(draft.kind),
              ],
            }))}
          />
        ) : (
          <p className="body note">{signal?.readable ? none(tab) : reason('unreadable', null)}</p>
        )}
      </Panel>
      <Preface connections={mail ?? []} />
    </>
  );

  return (
    <>
      <Head title="Drafts" sub="Signal writes a draft for each person. You send it." />
      <Tabs
        items={DRAFTS.map((view) => ({
          text: VIEWS[view],
          href: to(project.name, { on: 'drafts', tab: view, id: null }),
          on: view === tab,
        }))}
      />
      {/* Above the list: the draft that it is about can stand far from the end. */}
      <Said line={refused ? { text: refused, problem: true } : null} />
      {signal && (
        <div className="drafts">
          {open ? (
            <Columns
              ratio={[2, 3]}
              wide={list}
              side={
                <Letter
                  // What was asked of one draft is not asked of the next.
                  key={open.id}
                  project={project.name}
                  draft={open}
                  last={ran}
                  locked={state.doing.draft === open.id}
                  connections={mail ?? []}
                  posted={state.posted[open.id]}
                  nextHref={
                    nextWaiting
                      ? to(project.name, { on: 'drafts', tab: 'waiting', id: nextWaiting.id })
                      : undefined
                  }
                  mail={(one) => acts.open(one, 'mail')}
                  page={(one) => acts.open(one, 'page')}
                  mark={acts.mark}
                  edit={acts.editDraft}
                  send={acts.send}
                />
              }
            />
          ) : (
            list
          )}
        </div>
      )}
    </>
  );
}
