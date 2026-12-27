import { Notification } from 'electron';
import type { Logged } from '../shared/activity';

export interface Notice {
  title: string;
  body: string;
  /** Hash route inside the app to navigate to when the user clicks the notification. */
  hash: string;
}

const projectHash = (name: string, tail = '') => `#/p/${encodeURIComponent(name)}${tail}`;

/**
 * Turns a high-signal activity log entry into a concise macOS notification payload,
 * or null for routine background events that should stay silent.
 */
export function summarizeNote(projectName: string, entry: Logged): Notice | null {
  if (entry.did === 'ended') {
    const actor = entry.who === 'beacon' ? 'Beacon' : 'Forge';
    if (entry.end === 'broke' || entry.end === 'failing') {
      return {
        title: `${projectName}: Release check failed`,
        body: `Task ${entry.task} failed live verification and needs your review.`,
        hash: projectHash(projectName, `/tasks/${entry.task}`),
      };
    }
    if (entry.pull !== null) {
      return {
        title: `${projectName}: PR #${entry.pull} ready to review`,
        body: `${actor} opened pull request #${entry.pull} for task ${entry.task}.`,
        hash: projectHash(projectName, `/tasks/${entry.task}`),
      };
    }
    if (entry.end === 'released') {
      return {
        title: `${projectName}: Change released`,
        body: `${actor} shipped task ${entry.task} and the live check passed.`,
        hash: projectHash(projectName, `/tasks/${entry.task}`),
      };
    }
    return null;
  }

  if (entry.did === 'answered' && entry.asks) {
    return {
      title: `${projectName}: Helm has a question`,
      body: `Helm asked a question on task ${entry.task} and is waiting for your reply.`,
      hash: projectHash(projectName, `/tasks/${entry.task}`),
    };
  }

  if (entry.did === 'sought' && entry.ran.ok && entry.ran.added > 0) {
    const count = entry.ran.added;
    return {
      title: `${projectName}: ${count === 1 ? '1 outreach draft ready' : `${count} outreach drafts ready`}`,
      body: 'Signal wrote new outreach drafts waiting for your review.',
      hash: projectHash(projectName, '/drafts'),
    };
  }

  return null;
}

/**
 * Builds the notification for a release whose watch an earlier start of the app did not see the
 * end of, when the live page gave no answer in the watch after the next start. No log entry
 * stands for this: no agent worked.
 */
export function summarizeRewatch(projectName: string, task: number): Notice {
  return {
    title: `${projectName}: Live page gives no answer`,
    body: `Task ${task} was released before GritShip was closed. Its live page gives no answer now, and the release was not undone.`,
    hash: projectHash(projectName, `/tasks/${task}`),
  };
}

/** Displays a native macOS notification if supported and navigates on click. */
export function deliverNotice(notice: Notice, onClick: (hash: string) => void): void {
  if (!Notification.isSupported()) return;
  const item = new Notification({ title: notice.title, body: notice.body });
  item.on('click', () => onClick(notice.hash));
  item.show();
}
