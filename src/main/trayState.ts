import { known as agentsOf } from './engine/agents';
import { known as beaconOf } from './engine/beacon';
import { failing, known as boardOf } from './engine/board';
import { known as forgeOf } from './engine/forge';
import { known as helmOf } from './engine/helm';
import { list } from './engine/project';
import { known as signalOf } from './engine/signal';
import type { Task } from '../shared/board';
import type { Helm } from '../shared/helm';
import { releaseProblem } from '../shared/deployment';
import { repairGroups, scheduledPull } from '../shared/sentinel';
import { foreign } from '../shared/strangers';
import { setAside } from '../shared/stuck';
import type { ProjectSummary } from './menu';

/**
 * True when an open task on which no agent works waits for the owner. The screens count the same
 * way, in `standing` of src/renderer/src/counting.ts, and the two numbers stand side by side.
 */
export function waits(task: Task, helm?: Pick<Helm, 'retries' | 'sentinel'>): boolean {
  if (setAside(task)) return false;
  const asked = task.notes?.findLast((note) => note.by !== 'forge' && note.by !== 'beacon');
  if (asked?.by === 'helm' && asked.asks === true) return true;
  const did = task.forged;
  if (task.approval && (!did || (!did.ok && did.why === 'later'))) return true;
  const next = scheduledPull(task, helm?.sentinel?.work);
  if ((next && next !== 'shared') || helm?.retries?.includes(task.id)) return false;
  if (!did) {
    return (
      (task.outside?.able === true && foreign(task)) ||
      (task.priority === 'p1' && task.auto === false && task.by !== 'you')
    );
  }
  // Helm gives a task again for which no AI was there, but none that waits for a yes of the owner.
  if (!did.ok) return did.why !== 'later' || (task.outside?.able === true && foreign(task));
  if (failing(did.checks) || !did.released?.ok) return true;
  // The main branch has the change. Only a release that failed is left for the owner.
  return releaseProblem(did.released) !== null;
}

/** Counts items waiting for the user and detects any active agent across all projects. */
export function summarizeProjects(): {
  helm: number;
  waiting: number;
  working: string | null;
  projects: ProjectSummary[];
} {
  let helm = 0;
  let waiting = 0;
  let working: string | null = null;
  const projects: ProjectSummary[] = [];

  for (const project of list()) {
    const h = helmOf(project.name);
    const b = boardOf(project.name);
    const f = forgeOf(project.name);
    const s = signalOf(project.name);
    const bc = beaconOf(project.name);
    const ag = agentsOf(project.name);

    if (h.on) helm++;

    let projectWaiting = 0;
    if (h.asks) projectWaiting++;
    projectWaiting += s.drafts.filter((d) => !d.closed && d.tried).length;
    const attention = b.tasks.filter(
      (task) => !task.closed && f.task !== task.id && bc.work?.task !== task.id && waits(task, h),
    );
    const { folded } = repairGroups(b.tasks, attention, h.sentinel);
    projectWaiting += attention.filter((t) => !folded.has(t.id)).length;
    waiting += projectWaiting;

    let activeLabel: string | null = null;
    if (f.task !== null) activeLabel = `Forge on ${project.name}`;
    else if (bc.work?.task != null) activeLabel = `Beacon on ${project.name}`;
    else if (h.busy) activeLabel = `Helm on ${project.name}`;
    else if (b.running) activeLabel = `Radar on ${project.name}`;
    else if (bc.running) activeLabel = `Beacon on ${project.name}`;
    else if (s.running) activeLabel = `Signal on ${project.name}`;
    else {
      const own = ag.agents.find((a) => a.running);
      if (own) activeLabel = `${own.name} on ${project.name}`;
    }
    if (activeLabel && !working) working = activeLabel;

    projects.push({
      name: project.name,
      waiting: projectWaiting,
      working: activeLabel !== null,
    });
  }

  return { helm, waiting, working, projects };
}
