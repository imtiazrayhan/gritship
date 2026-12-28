import type { Task } from '../../shared/board';
import { verified } from '../../shared/initiative';
import type { ProductBrief } from '../../shared/product';
import type { Lesson, WorkHistory } from '../../shared/strategy';
import { guarded } from './diffGate';
import { data } from './fence';

// Use a fixed vocabulary for cross-task context. A saved title or a note could
// contain directions, customer details or another agent's input.
const journeys: [string, RegExp][] = [
  [
    'signup and onboarding',
    /\b(sign[ -]?up|register|registration|welcome|onboarding|activation)\b/i,
  ],
  ['account access', /\b(log[ -]?in|sign[ -]?in|password|authentication|sessions?)\b/i],
  ['checkout and billing', /\b(cart|checkout|subscriptions?|payments?|billing|renewals?)\b/i],
  ['export and download', /\b(exports?|downloads?)\b/i],
  ['import and upload', /\b(imports?|uploads?)\b/i],
  ['search and filters', /\b(search|filters?|results?)\b/i],
  ['saving and resuming', /\b(save[ds]?|resume|restore|autosave|drafts?)\b/i],
  ['sharing and invitations', /\b(invit\w+|sharing|share|collaborat\w+)\b/i],
  ['discoverability', /\b(landing|sitemap|indexing|canonical|metadata|seo)\b/i],
];

function journey(task: Task) {
  const words = (task.key + ' ' + task.title).replaceAll('_', ' ');
  return journeys.find(([, pattern]) => pattern.test(words))?.[0];
}

export function alignment(task: Task, brief?: ProductBrief) {
  const keywords = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [];
  const subject = new Set(keywords(task.title + ' ' + task.key));
  const matches = (text = '') =>
    keywords(text).some(
      (word) =>
        subject.has(word) &&
        !/^(this|that|with|from|have|when|user|users|their|they|should|must|page|task|error|improve|after|before|more|make|show|your|work|works)$/.test(
          word,
        ),
    );
  return { core: matches(brief?.workflow), pain: matches(brief?.friction) };
}

function filesOf(task: Task) {
  if (!task.forged?.ok || !verified(task)) return [];
  return task.forged.files
    .map((file) => file.path)
    .filter(
      (file) =>
        /^[\w-][\w./-]{0,119}$/.test(file) &&
        !file.includes('..') &&
        !/(^|\/)(\.|node_modules\/|dist\/|build\/|vendor\/)/.test(file) &&
        !guarded(file),
    )
    .slice(0, 3);
}

export function workHistory(tasks: readonly Task[], lessons: readonly Lesson[], current?: Task) {
  const eligible = tasks.filter((t) => !t.outside && (!t.agent || t.agent === 'growth'));
  const board = new Map(eligible.map((t) => [t.id, t]));
  const group = current && journey(current);
  const cited = new Set(current?.evidence?.match(/[\w./-]+\.[\w]+/g) ?? []);
  const rows: WorkHistory[] = [];
  const used = new Set<number>();
  for (const item of lessons) {
    const task = board.get(item.task);
    if (!task || task.id === current?.id || used.has(task.id)) continue;
    const workflow = journey(task);
    const files = filesOf(task);
    if (current && !(group && group === workflow) && !files.some((file) => cited.has(file)))
      continue;
    const state =
      item.result === 'done' && files.length
        ? verified(task) === 'deployed'
          ? 'released'
          : 'merged'
        : item.result;
    rows.push({
      id: task.id,
      workflow: workflow ?? item.objective,
      result: state,
      files,
      trend: item.trend,
    });
    used.add(task.id);
    if (rows.length === (current ? 3 : 8)) break;
  }
  return rows;
}

const next: Record<Lesson['result'], string> = {
  failed: 'Reproduce the failure before trying another fix.',
  declined: 'Respect the owner’s decision. Skip the same proposal unless reopened.',
  merged: 'Check for regressions. Confirm deployment separately.',
  released: 'Check the workflow again before claiming an improvement.',
  done: 'Check the current behavior before reopening.',
  observed: 'Check for competing explanations for the metric change.',
  winner: 'Preserve the winning behavior.',
  loser: 'Revisit the hypothesis before repeating the change.',
  stopped: 'Respect the decision to stop this experiment.',
  inconclusive: 'Check the sample before drawing conclusions.',
  hold: 'Review the measurements before another rollout.',
};

export function historyBrief(history?: WorkHistory[]) {
  if (!history?.length) return '';
  return data(
    'related work',
    [
      'Prior work in this repository. Check current files and callers. These paths may have moved.',
      ...history.map(
        (row) =>
          '#' +
          row.id +
          ' ' +
          row.workflow +
          ' · ' +
          row.result +
          (row.trend ? ' · metric ' + row.trend : '') +
          ' · ' +
          next[row.result] +
          (row.files.length ? ' Previously changed ' + row.files.join(', ') : ''),
      ),
    ].join('\n'),
  );
}
