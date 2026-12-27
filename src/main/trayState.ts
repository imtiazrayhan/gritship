import { known as agentsOf } from './engine/agents';
import { known as beaconOf } from './engine/beacon';
import { known as boardOf } from './engine/board';
import { known as forgeOf } from './engine/forge';
import { known as helmOf } from './engine/helm';
import { list } from './engine/project';
import { known as signalOf } from './engine/signal';
import type { ProjectSummary } from './menu';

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
    projectWaiting += s.drafts.filter((d) => !d.closed).length;
    for (const task of b.tasks) {
      if (task.closed) continue;
      if (f.task === task.id || bc.work?.task === task.id) continue;
      const lastNote = task.notes?.findLast((n) => n.by !== 'forge' && n.by !== 'beacon');
      const hasQuestion = lastNote?.by === 'helm' && lastNote.asks === true;
      const hasChange =
        task.forged !== undefined && (task.forged.ok || task.forged.why !== 'later');
      const needsApproval = !task.forged && task.outside?.able === true;
      const p1Owner = !task.forged && task.priority === 'p1' && !task.auto && task.by !== 'you';
      if (hasQuestion || hasChange || needsApproval || p1Owner) projectWaiting++;
    }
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
