import { Notification } from 'electron';
import type { Logged } from '../shared/activity';

export interface Notice {
  title: string;
  body: string;
  /** Hash route inside the app to navigate to when the user clicks the notification. */
  hash: string;
}

const projectHash = (name: string, tail = '') => `#/p/${encodeURIComponent(name)}${tail}`;

/** What the Mac says of an entry in the log, or null when it stays silent. */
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
    if (entry.failed !== null) {
      return {
        title: `${projectName}: Check failed`,
        body: `The check ${entry.failed} failed on the change of ${actor} for task ${entry.task}.`,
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

/**
 * Says that agy gets no jobs until the owner has its installed version tested. `claude` is true
 * when Claude Code is ready, and so does all the work meanwhile. No word says that agy was
 * updated: the same version, installed again, waits for the test too.
 */
export function untriedNotice(claude: boolean): Notice {
  return {
    title: 'agy waits for its limits test',
    body: claude
      ? 'It gets no jobs until then, so all work runs on your Claude plan. Run the test under "AI tools".'
      : 'It gets no jobs until then. Claude Code is not ready either, so all work has stopped. See "AI tools".',
    hash: '#/tools',
  };
}

/**
 * True when the page at `address` shows what a notice is about, so that the notice would say what
 * the owner sees. A tab, or the draft that is open, stands in the address after the screen.
 */
export function shows(address: string, hash: string): boolean {
  const from = address.indexOf('#');
  const here = from < 0 ? '' : address.slice(from);
  return here === hash || here.startsWith(`${hash}/`) || here.startsWith(`${hash}?`);
}

// The notifications that the owner can still click. Without this nothing holds one once it is on
// the screen: it is then cleared from memory, and a click on it later does nothing.
const open = new Set<Notification>();
/** macOS does not always say that one is gone, so only the newest are held. */
export const HELD = 50;

export function deliverNotice(notice: Notice, onClick: (hash: string) => unknown): void {
  if (!Notification.isSupported()) return;
  const item = new Notification({ title: notice.title, body: notice.body });
  const gone = () => open.delete(item);
  item.on('click', () => {
    gone();
    onClick(notice.hash);
  });
  item.on('close', gone);
  item.on('failed', gone);
  open.add(item);
  for (const old of open) {
    if (open.size <= HELD) break;
    open.delete(old);
  }
  item.show();
}

/** How many notifications are held for a click. */
export const held = (): number => open.size;
