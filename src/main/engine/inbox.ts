// Local choices about conversations. No subject, message body or address is kept here.
import fs from 'node:fs';
import path from 'node:path';
import {
  linkedTask,
  liveFix,
  type Inbox,
  type InboxResult,
  type ThreadState,
} from '../../shared/inbox';
import { KNOWLEDGE, type Connection, type Mailbox } from '../../shared/mail';
import { isRecord } from './ask';
import { write } from './atomic';
import { add, isDate, known as board } from './board';
import { visible } from './fence';
import { isQuiet } from './hours';
import type { Quiet } from '../../shared/helm';
import { find } from './profile';
import { list, projectsRoot } from './project';
import { redact } from './redact';

const uuid = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
const thread = new RegExp('^(?:gmail/[1-9][0-9]{0,19}|resend/' + uuid + ':' + uuid + ')$', 'i');
const stamp = (value: unknown): value is string => isDate(value) && value.length <= 40;
const positive = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const notes = (s: unknown): s is string =>
  typeof s === 'string' &&
  s.length <= KNOWLEDGE &&
  visible(s) === s &&
  !/[^\P{Cc}\n\t]|\p{Cs}/u.test(s);

function valid(row: unknown): row is ThreadState {
  if (!isRecord(row) || !stamp(row.account)) return false;
  if ([row.seen, row.done, row.waiting, row.alerted].some((d) => d !== undefined && !stamp(d)))
    return false;
  if (row.until !== undefined && !positive(row.until)) return false;
  if (row.support !== undefined && typeof row.support !== 'boolean') return false;
  const task = row.task;
  return (
    task === undefined ||
    (isRecord(task) &&
      positive(task.id) &&
      stamp(task.added) &&
      typeof task.notify === 'boolean' &&
      (task.notified === undefined ||
        (typeof task.notified === 'string' &&
          /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(task.notified))))
  );
}

function fileOf(name: unknown, root: string) {
  const project = find(name, root);
  if (!project) return;
  const folder = path.join(root, project.name);
  if (fs.lstatSync(folder).isDirectory()) return path.join(folder, 'inbox.json');
}

function load(file: string): Inbox | null {
  try {
    if (!fs.lstatSync(file).isFile()) return null;
    const value: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (
      !isRecord(value) ||
      typeof value.background !== 'boolean' ||
      !notes(value.knowledge) ||
      (value.background && !positive(value.enabledAt)) ||
      !isRecord(value.threads) ||
      !Object.entries(value.threads).every(([key, row]) => thread.test(key) && valid(row))
    )
      return null;
    return value as unknown as Inbox;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT'
      ? { background: false, knowledge: '', threads: {} }
      : null;
  }
}

export function inbox(name: unknown, root = projectsRoot): Inbox | null {
  try {
    const file = fileOf(name, root);
    return file ? load(file) : null;
  } catch {
    return null;
  }
}

function connection(accounts: readonly Connection[], service: unknown) {
  return accounts.find((c) => c.service === service)?.added;
}

export function changeInbox(
  name: unknown,
  action: unknown,
  accounts: readonly Connection[],
  root = projectsRoot,
  now = Date.now(),
): InboxResult {
  const no = (why: string): InboxResult => ({ ok: false, why });
  const invalid = 'Check your selection and try again.';
  let created: number | undefined;
  try {
    const file = fileOf(name, root);
    const data = file && load(file);
    if (!file || !data) return no('Mailbox settings could not be read. No changes were made.');
    if (!isRecord(action)) return no(invalid);
    const a = action;
    if (a.do === 'settings') {
      if (typeof a.background !== 'boolean' || !notes(a.knowledge)) return no(invalid);
      if (a.background && !data.background) data.enabledAt = now;
      if (!a.background) delete data.enabledAt;
      data.background = a.background;
      data.knowledge = a.knowledge.trim();
    } else {
      const account = connection(accounts, a.service);
      if (!account || !stamp(account) || account !== a.account)
        return no('This mail connection changed. Refresh the Mailbox.');
      if (typeof a.id !== 'string' || typeof a.service !== 'string') return no(invalid);
      const key = a.service + '/' + a.id;
      if (!thread.test(key)) return no(invalid);
      const old = data.threads[key];
      const row: ThreadState = old?.account === account ? old : { account };
      switch (a.do) {
        case 'seen':
        case 'waiting':
        case 'done':
          if (!stamp(a.date)) return no(invalid);
          if (a.do === 'seen' && row.seen && Date.parse(row.seen) >= Date.parse(a.date))
            return { ok: true, inbox: data };
          row[a.do] = a.date;
          if (a.do !== 'seen') delete row.until;
          if (a.do === 'waiting') delete row.done;
          break;
        case 'snooze':
          if (a.hours !== 1 && a.hours !== 24 && a.hours !== 168) return no(invalid);
          row.until = now + a.hours * 3_600_000;
          delete row.done;
          break;
        case 'open':
          delete row.done;
          delete row.until;
          break;
        case 'support':
          if (typeof a.on !== 'boolean') return no(invalid);
          row.support = a.on;
          break;
        case 'create':
        case 'link': {
          if (row.task) return no('Unlink the current task before linking another.');
          let task;
          if (a.do === 'create') {
            if (
              !isRecord(a.own) ||
              typeof a.own.title !== 'string' ||
              !a.own.title.trim() ||
              a.own.title.length > 120 ||
              typeof a.own.todo !== 'string' ||
              a.own.todo.length > 1200
            )
              return no(invalid);
            // Even after owner review, imported words stay outside input for Helm and Forge.
            const did = add(
              name,
              {
                title: redact(visible(a.own.title)),
                todo: redact(visible(a.own.todo)),
                priority: a.own.priority,
              },
              root,
              true,
            );
            if (!did.ok) return no('Could not add this task. Check the title and board.');
            task = did.board.tasks.at(-1);
            created = task?.id;
          } else task = board(name, root).tasks.find((t) => t.id === a.task);
          if (!task) return no('This task is no longer available.');
          row.task = { id: task.id, added: task.added, notify: false };
          break;
        }
        case 'unlink':
          delete row.task;
          break;
        case 'notify':
          if (!row.task || typeof a.on !== 'boolean') return no(invalid);
          row.task.notify = a.on;
          break;
        default:
          return no(invalid);
      }
      data.threads[key] = row;
    }
    write(file, data);
    return { ok: true, inbox: data };
  } catch {
    return no(
      created
        ? 'Task #' +
            created +
            ' was added. Link it as an existing task when the Mailbox can save changes.'
        : 'Could not save your Mailbox changes.',
    );
  }
}

/** The page can request a task update only for a linked task with a confirmed deployment. */
export function writingContext(
  name: unknown,
  service: unknown,
  id: unknown,
  accounts: readonly Connection[],
  root = projectsRoot,
) {
  const info = inbox(name, root);
  const mark =
    typeof service === 'string' && typeof id === 'string' && info?.threads[service + '/' + id];
  const task =
    mark &&
    mark.task &&
    mark.account === connection(accounts, service) &&
    linkedTask(mark, board(name, root).tasks);
  return { knowledge: info?.knowledge ?? '', ...(task && liveFix(task) && { shipped: task.id }) };
}

export interface MailNotice {
  key: string;
  task?: number;
}

/** Re-read choices after a background check. Nothing may be sent or drafted by this timer. */
export function notices(
  name: string,
  accounts: readonly Connection[],
  box: Mailbox,
  root = projectsRoot,
  now = Date.now(),
) {
  const found: MailNotice[] = [];
  const file = fileOf(name, root);
  const data = file && load(file);
  if (!file || !data) return found;
  if (data.background && data.enabledAt) {
    for (const { service, added } of accounts) {
      const list = box[service];
      if (!list?.ok) continue;
      for (const item of list.conversations) {
        const key = service + '/' + item.id;
        const date = Date.parse(item.date);
        if (
          !thread.test(key) ||
          item.own ||
          item.bounced ||
          item.optedOut ||
          !stamp(item.date) ||
          date <= Math.max(data.enabledAt, Date.parse(added)) ||
          date > now
        )
          continue;
        const old = data.threads[key];
        const row: ThreadState = old?.account === added ? old : { account: added };
        if (
          (row.until && row.until > now) ||
          [row.seen, row.alerted, row.done, row.waiting].some((s) => s && Date.parse(s) >= date)
        )
          continue;
        row.alerted = item.date;
        data.threads[key] = row;
        found.push({ key });
      }
    }
  }
  const links = Object.entries(data.threads).filter(([, row]) => row.task?.notify);
  if (links.length) {
    const tasks = board(name, root).tasks;
    for (const [key, row] of links) {
      if (row.account !== connection(accounts, key.split('/')[0])) continue;
      const task = linkedTask(row, tasks);
      const commit = task && liveFix(task);
      if (!row.task || !commit || row.task.notified === commit) continue;
      row.task.notified = commit;
      found.push({ key, task: row.task.id });
    }
  }
  if (found.length) write(file, data);
  return found;
}

/** One pass at a time, even when a mail service is slow. Watching a deployment alone needs no mail access. */
export function mailChecks(
  io: {
    read(name: string): Promise<Mailbox>;
    connections(name: string): Connection[];
    quiet(name: string): Quiet | undefined;
    alert(name: string, items: MailNotice[]): void;
  },
  root = projectsRoot,
) {
  let busy = false;
  return async () => {
    if (busy) return;
    busy = true;
    try {
      for (const { name } of list(root)) {
        const data = inbox(name, root);
        if (
          !data ||
          (!data.background && !Object.values(data.threads).some((row) => row.task?.notify))
        )
          continue;
        try {
          const quiet = io.quiet(name);
          if (quiet && isQuiet(quiet, new Date())) continue;
          const accounts = io.connections(name);
          if (!accounts.length) continue;
          const box = data.background ? await io.read(name) : {};
          const current = io.connections(name);
          const same = accounts.filter(
            (account) => connection(current, account.service) === account.added,
          );
          const items = notices(name, same, box, root);
          if (items.length) io.alert(name, items);
        } catch {
          // An unavailable project or mail account should not delay the next project.
        }
      }
    } finally {
      busy = false;
    }
  };
}
