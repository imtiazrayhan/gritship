import type { Own, Task } from './board';
import { confirmed } from './deployment';
import type { Service } from './mail';

export interface ThreadState {
  /** Connection time isolates local marks when an account is replaced. */
  account: string;
  seen?: string;
  alerted?: string;
  done?: string;
  waiting?: string;
  until?: number;
  support?: boolean;
  task?: { id: number; added: string; notify: boolean; notified?: string };
}

export interface Inbox {
  background: boolean;
  enabledAt?: number;
  knowledge: string;
  threads: Record<string, ThreadState>;
}

export type ThreadRef = { service: Service; id: string; account: string };
export type ThreadAction =
  | { do: 'seen' | 'done' | 'waiting'; date: string }
  | { do: 'open' | 'unlink' }
  | { do: 'snooze'; hours: 1 | 24 | 168 }
  | { do: 'support' | 'notify'; on: boolean }
  | { do: 'create'; own: Own }
  | { do: 'link'; task: number };
export type InboxAction =
  { do: 'settings'; background: boolean; knowledge: string } | (ThreadRef & ThreadAction);

export type InboxResult = { ok: true; inbox: Inbox } | { ok: false; why: string };

/** Confirm the actual revision on the live site before suggesting that a fix shipped. */
export function liveFix(task: Task) {
  const work = task.forged;
  if (!work?.ok || !work.released?.ok || !work.pushed?.ok) return;
  const release = work.released;
  if (work.pushed.commit !== release.commit || !confirmed(release) || release.seen?.up === false)
    return;
  const checks = release.trial?.end;
  if (
    (release.expectsTrial || release.trial) &&
    (!checks?.ran ||
      !checks.steps.length ||
      checks.left.length ||
      checks.marks ||
      checks.steps.some((step) => !step.ok || step.empty))
  )
    return;
  return release.commit;
}

export function linkedTask(mark: ThreadState | undefined, tasks: readonly Task[]) {
  const link = mark?.task;
  return link && tasks.find((task) => task.id === link.id && task.added === link.added);
}
