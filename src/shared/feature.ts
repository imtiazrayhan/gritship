import type { Priority, TaskKind } from './board';
import type { Message } from './chat';

export interface Feature {
  title: string;
  why: string;
  scope: string;
  acceptance: string;
}

/** The exact draft shown for review. Only the app assigns its ID. */
export interface Proposal extends Feature {
  id: string;
  tasks: { title: string; kind: TaskKind; priority: Priority; todo: string; done: string }[];
}

export type Choice = 'approve' | 'decline';

/** Saved with the tasks in one board write. An empty list records a declined proposal. */
export interface FeatureDecision extends Feature {
  id: string;
  chat: number;
  at: string;
  tasks: number[];
}

export function latestProposal({ messages }: { messages: readonly Message[] }) {
  const last = messages.findLast((m) => m.by === 'agent' && m.proposal);
  return last?.by === 'agent' ? last.proposal : undefined;
}
