import { useEffect, useId, useState } from 'react';
import type { Task } from '../../shared/board';
import {
  linkedTask,
  liveFix,
  type Inbox,
  type ThreadAction,
  type ThreadRef,
  type ThreadState,
} from '../../shared/inbox';
import { KNOWLEDGE, type Conversation, type Opened } from '../../shared/mail';
import type { Acts, State } from './desk';
import { markOf, statusOf } from './inboxView';
import { LinkOutreach, OutreachControls } from './Outreach';
import { More, Said } from './Parts';
import { moment } from './planning';
import { SERVICES, to } from './route';
import type { Line } from './beaconing';

export function InboxSettings({ saved, change }: { saved: Inbox; change: Acts['changeInbox'] }) {
  const label = useId();
  const [knowledge, setKnowledge] = useState(saved.knowledge);
  const [background, setBackground] = useState(saved.background);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Line | null>(null);
  const save = async () => {
    setBusy(true);
    const did = await change({ do: 'settings', background, knowledge });
    setBusy(false);
    if (did.ok) setKnowledge(did.inbox.knowledge);
    setResult(
      did.ok
        ? { text: 'Mailbox settings saved.', problem: false }
        : { text: did.why, problem: true },
    );
  };
  return (
    <More title="Mailbox settings">
      <form
        className="words mail-settings"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label className="check">
          <input
            type="checkbox"
            disabled={busy}
            checked={background}
            onChange={(e) => {
              setBackground(e.target.checked);
              setResult(null);
            }}
          />
          Check for new mail in the background
        </label>
        <p className="hint">
          Check the connected accounts for this project about every five minutes while GritShip
          runs, outside quiet hours. New messages can trigger a Mac notification. This uses no AI.
        </p>
        <label htmlFor={label}>Approved facts for replies</label>
        <p className="hint">
          Add public details such as prices, features, answers to common questions or excerpts from
          your docs. Saved on this Mac and shared with your AI provider when you draft or rewrite a
          reply. Leave out private details.
        </p>
        <textarea
          id={label}
          rows={4}
          value={knowledge}
          disabled={busy}
          maxLength={KNOWLEDGE}
          onChange={(e) => {
            setKnowledge(e.target.value);
            setResult(null);
          }}
        />
        <div className="row">
          <button
            className="button"
            type="submit"
            disabled={busy || (knowledge === saved.knowledge && background === saved.background)}
          >
            Save mailbox settings
          </button>
          <Said line={result} />
        </div>
      </form>
    </More>
  );
}

type OpenMail = Extract<Opened, { ok: true }>;

function PrepareTask({
  opened,
  busy,
  save,
  cancel,
}: {
  opened: OpenMail;
  busy: boolean;
  save: (action: ThreadAction) => void;
  cancel: () => void;
}) {
  const label = useId();
  const last = opened.messages.findLast((mail) => !mail.own);
  // Keep quoted history and addresses out of the editable preview where possible.
  const plain = (words: string) => words.replace(/\b[\w.+-]+@[\w.-]+\b/g, '[address]');
  const [title, setTitle] = useState(
    plain(opened.subject.replace(/^(?:(?:re|fwd?):\s*)+/i, '')).slice(0, 120),
  );
  const [todo, setTodo] = useState(
    plain(last?.text.split(/\n(?:>|On .+ wrote:|-- ?\n)/i)[0] ?? '')
      .trim()
      .slice(0, 1200),
  );
  return (
    <form
      className="words"
      onSubmit={(e) => {
        e.preventDefault();
        save({ do: 'create', own: { title, todo, priority: 'p2' } });
      }}
    >
      <label htmlFor={label}>Task title</label>
      <input
        id={label}
        value={title}
        required
        maxLength={120}
        onChange={(e) => setTitle(e.target.value)}
      />
      <label htmlFor={label + '-todo'}>Report for the board</label>
      <textarea
        id={label + '-todo'}
        rows={4}
        value={todo}
        maxLength={1200}
        onChange={(e) => setTodo(e.target.value)}
      />
      <p className="hint">
        Remove private details before adding. Agents can read the saved task. Code changes require
        your approval.
      </p>
      <div className="row">
        <button className="button primary" type="submit" disabled={busy || !title.trim()}>
          Add to board
        </button>
        <button className="button" type="button" disabled={busy} onClick={cancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function ThreadTools({
  project,
  state,
  acts,
  reference,
  opened,
  row,
  mark,
}: {
  project: string;
  state: State;
  acts: Acts;
  reference: ThreadRef;
  opened: OpenMail;
  row?: Conversation;
  mark?: ThreadState;
}) {
  const { service, id } = reference;
  const { board, signal } = state.facts;
  const task = linkedTask(mark, board?.tasks ?? []);
  const [edit, setEdit] = useState<'create' | 'link' | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const last = opened.messages.at(-1);
  const date = last?.date;
  const { changeInbox } = acts;
  useEffect(() => {
    if (date && (!mark?.seen || Date.parse(mark.seen) < Date.parse(date)))
      void changeInbox({ ...reference, do: 'seen', date });
  }, [date, mark?.seen, service, id, reference.account, changeInbox]);
  const run = async (action: ThreadAction) => {
    setBusy(true);
    setProblem('');
    const did = await changeInbox({ ...reference, ...action });
    setBusy(false);
    if (!did.ok) setProblem(did.why);
    else if (action.do === 'link' || action.do === 'create') setEdit(null);
  };
  const status = statusOf(
    row ?? { id, subject: opened.subject, address: '', name: '', date: date ?? '' },
    mark,
    opened,
  );
  const draft = signal?.drafts.find((d) => d.id === row?.pitch && d.closed?.as === 'sent');
  const live = task && liveFix(task);
  return (
    <div className="body thread-tools">
      {signal &&
        (draft ? (
          <OutreachControls
            key={draft.id}
            signal={signal}
            project={project}
            draft={draft}
            act={acts.outreach}
            inMailbox
          />
        ) : (
          <LinkOutreach
            service={service}
            id={id}
            signal={signal}
            project={project}
            act={acts.outreach}
          />
        ))}
      <div className="row" role="group" aria-label="Organize conversation">
        {status.done || status.snoozed ? (
          <button
            className="button"
            type="button"
            disabled={busy}
            onClick={() => void run({ do: 'open' })}
          >
            {status.done ? 'Reopen' : 'Unsnooze'}
          </button>
        ) : (
          <>
            {date && (
              <button
                className="button"
                type="button"
                disabled={busy}
                onClick={() => void run({ do: 'done', date })}
              >
                Mark done
              </button>
            )}
            <select
              aria-label="Snooze conversation"
              value=""
              disabled={busy}
              onChange={(e) => {
                const hours = Number(e.target.value);
                if (hours === 1 || hours === 24 || hours === 168) void run({ do: 'snooze', hours });
              }}
            >
              <option value="" disabled>
                Snooze
              </option>
              <option value="1">One hour</option>
              <option value="24">One day</option>
              <option value="168">One week</option>
            </select>
          </>
        )}
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => void run({ do: 'support', on: !status.support })}
        >
          {status.support ? 'Remove from support' : 'Mark as support'}
        </button>
      </div>
      {status.snoozed && mark?.until && (
        <p className="hint">Snoozed until {moment(new Date(mark.until).toISOString())}</p>
      )}
      {mark?.task ? (
        <div className="row">
          {task ? (
            <a href={to(project, { on: 'task', id: task.id })}>
              #{task.id} · {task.title}
            </a>
          ) : (
            <span className="hint">Task #{mark.task.id}</span>
          )}
          {live ? (
            <span className="hint">Deployment verified</span>
          ) : (
            <label className="check">
              <input
                type="checkbox"
                disabled={busy}
                checked={mark.task.notify}
                onChange={(e) => void run({ do: 'notify', on: e.target.checked })}
              />
              Notify when fixed
            </label>
          )}
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => void run({ do: 'unlink' })}
          >
            Unlink task
          </button>
        </div>
      ) : edit === 'create' ? (
        <PrepareTask
          opened={opened}
          busy={busy}
          save={(action) => void run(action)}
          cancel={() => setEdit(null)}
        />
      ) : edit === 'link' ? (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            const task = Number(new FormData(e.currentTarget).get('task'));
            if (task) void run({ do: 'link', task });
          }}
        >
          <select name="task" aria-label="Existing task" defaultValue="" required>
            <option disabled value="">
              Choose a task
            </option>
            {board?.tasks
              .slice()
              .reverse()
              .map((t) => (
                <option key={t.id} value={t.id}>
                  #{t.id} · {t.title}
                </option>
              ))}
          </select>
          <button type="submit" className="button" disabled={busy}>
            Link
          </button>
          <button type="button" className="button" disabled={busy} onClick={() => setEdit(null)}>
            Cancel
          </button>
        </form>
      ) : (
        <div className="row">
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => setEdit('create')}
          >
            Create task
          </button>
          {!!board?.tasks.length && (
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => setEdit('link')}
            >
              Link existing task
            </button>
          )}
        </div>
      )}
      {problem && (
        <p role="alert" className="note problem">
          {problem}
        </p>
      )}
    </div>
  );
}

/** Many conversations can report the same problem. */
export function RelatedMail({
  project,
  state,
  task,
}: {
  project: string;
  state: State;
  task: Task;
}) {
  const links = Object.keys(state.inbox?.threads ?? {}).flatMap((key) => {
    const [kind, id] = key.split('/');
    const service = SERVICES.find((s) => s === kind);
    if (!service || !id || !linkedTask(markOf(state, service, id), [task])) return [];
    return [to(project, { on: 'mailbox', talk: { service, id } })];
  });
  if (!links.length) return null;
  return (
    <div className="row">
      {links.map((href, i) => (
        <a href={href} key={href}>
          Linked conversation{links.length > 1 ? ' ' + (i + 1) : ''}
        </a>
      ))}
    </div>
  );
}
