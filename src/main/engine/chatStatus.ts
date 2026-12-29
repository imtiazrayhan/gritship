// Project facts for one chat turn. Only the owner's question selects a GitHub lookup.
// All speakers get the same numbers, even if a second reply comes after midnight.
import type { Entry } from '../../shared/activity';
import type { Task } from '../../shared/board';
import type { Message } from '../../shared/chat';
import type { Project } from '../../shared/project';
import { known as activityOf } from './activity';
import { known as beaconOf } from './beacon';
import { known as boardOf } from './board';
import { dayOf } from './day';
import { known as forgeOf } from './forge';
import { pullStatus, pullStats, type PullMeasure, type PullStats } from './github';
import { known as sentinelOf } from './sentinel';
import { stateOf } from './services';
import { known as signalOf } from './signal';

const period =
  /\b(today|yesterday|this week|last week|this month|last month|(?:past|last) (?:[1-9]|[1-8]\d|90) days?)\b/i;
const pr = /\b(?:prs?|pull[ -]requests?|merges|what (?:was |has |got |did we )?merged?)\b/i;
const recap = /\b(?:what (?:changed|shipped|landed)|catch me up|project (?:update|recap))\b/;
const status =
  /\b(?:status|progress|working|worked|review|activity|happened|changed|shipped|completed|blocked|waiting|updates?|standup|recap|catch me up)\b/i;

function windowOf(label: string, now: Date, current: Date) {
  const midnight = (days: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  const monday = -((now.getDay() + 6) % 7);
  let start = midnight(0);
  let until = now;
  if (label === 'yesterday') {
    start = midnight(-1);
    until = new Date(midnight(0).getTime() - 1);
  } else if (label.endsWith('week')) {
    start = midnight(monday - (label === 'last week' ? 7 : 0));
    if (label === 'last week') until = new Date(midnight(monday).getTime() - 1);
  } else if (label.endsWith('month')) {
    start.setDate(1);
    if (label === 'last month') {
      until = new Date(start.getTime() - 1);
      start.setMonth(start.getMonth() - 1);
    }
  } else if (/\d/.test(label)) {
    start = midnight(1 - Number(label.split(' ')[1]));
  }
  const includes = (at: string) =>
    start.getTime() <= Date.parse(at) && Date.parse(at) <= until.getTime();
  const dates = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).formatRange(start, until);
  // A follow-up can refer to the previous day's “today”.
  const when =
    dayOf(now) === dayOf(current)
      ? label + ' (' + dates + ', local time)'
      : (dayOf(start) === dayOf(until) ? 'on ' : 'during ') + dates;
  return { start, until, includes, when };
}

const stamp = (at: string) => {
  const date = new Date(at);
  return dayOf(date) + ' ' + date.toTimeString().slice(0, 5);
};

export function taskDates(task: Task) {
  const opened = task.forged?.ok && task.forged.opened;
  const end = opened && opened.ok && opened.end;
  return [
    'added ' + stamp(task.added),
    task.closed && 'closed ' + stamp(task.closed.at),
    opened && opened.ok && 'PR #' + opened.number + (end ? ' ' + end.as + ' ' + stamp(end.at) : ''),
  ]
    .filter(Boolean)
    .join(', ');
}

function recent(entry: Entry) {
  const who = typeof entry.who === 'string' ? entry.who : 'custom agent ' + entry.who.id;
  const prefix = stamp(entry.at) + ' ' + who + ' ';
  switch (entry.did) {
    case 'decided':
      // A decision can quote an external error. Keep that text in the local Activity view.
      return prefix + 'recorded a decision on PR #' + entry.number;
    case 'gave':
      return prefix + 'assigned task ' + entry.task + ' to ' + (entry.to ?? 'forge');
    case 'began':
      return prefix + 'started task ' + entry.task;
    case 'answered':
      return prefix + 'answered on task ' + entry.task;
    case 'ended':
      return (
        prefix + 'task ' + entry.task + ' ' + entry.end + (entry.pull ? ', PR #' + entry.pull : '')
      );
    case 'sought':
    case 'ran':
      return prefix + (entry.ran.ok ? 'added ' + entry.ran.added : 'run failed');
    case 'note':
      return '';
  }
}

// Match only whole, unqualified count questions. Filters such as "by me", comparisons,
// instructions and multi-part questions need the ordinary conversation.
function countOf(text: string): PullMeasure | undefined {
  const words = text
    .replace(/^@helm[ ,]+/, '')
    .replace(/[?.!]+$/, '')
    .replace(period, '')
    .trim()
    .replace(/\s+/g, ' ');
  const question = words.replace(/\bpull[ -]requests?\b/, 'prs');
  if (
    /^how many (?:merges|prs? (?:(?:(?:have|had) (?:been|we) |were |got )?merged|did we merge))$/.test(
      question,
    )
  )
    return 'merged';
  if (/^how many prs? (?:(?:(?:have|had) (?:been|we) |were )?opened|did we open)$/.test(question))
    return 'opened';
  if (
    /^how many (?:open prs?(?: are there| do we have)?|prs? are (?:still )?open)(?: (?:now|right now))?$/.test(
      question,
    )
  )
    return 'open';
  return undefined;
}

function question(messages: readonly Message[]) {
  const questions = messages.filter((m) => m.by === 'you').reverse();
  const clean = (m: Message) => m.text.trim().toLowerCase().replace(/\s+/g, ' ');
  const words = clean(questions[0]!);
  let topic = words;
  let asOf = new Date(questions[0]!.at);
  let label = period.exec(topic)?.[0];
  // Only step back past short follow-ups. A new topic ends the chain.
  const follow =
    /^(?:(?:and|what about|how about)(?: |$))?(?:which ones|list them|show them|what were they|when|how many)?$/;
  for (const message of questions.slice(1)) {
    if (
      !follow.test(
        topic
          .replace(period, '')
          .replace(/[?.!]+$/, '')
          .trim(),
      )
    )
      break;
    topic = clean(message);
    if (!label && period.test(topic)) {
      label = period.exec(topic)?.[0];
      asOf = new Date(message.at);
    }
  }
  const count = countOf(topic);
  const number = Number(/\b(?:pr|pull[ -]request)\s*#?([1-9]\d{0,8})\b/.exec(topic)?.[1]);
  const summary = recap.test(topic);
  let measure: PullMeasure | undefined;
  if (pr.test(topic))
    measure =
      count ??
      (/\bmerg/.test(topic) ? 'merged' : /\b(opened|created)\b/.test(topic) ? 'opened' : 'open');
  else if (summary) measure = 'merged';
  const direct = !!count && (count === 'open' ? !label : !!label) && !/\bwhen\b/.test(words);
  return {
    words,
    number,
    measure,
    summary,
    direct,
    asOf,
    label,
    list: /which ones|list them|show them|what were they/.test(words),
  };
}

function unavailable(result: PullStats | null) {
  if (!result) return 'GitHub is off for this project.';
  if (!result.ok) {
    if (result.why === 'signin' || result.why === 'tools')
      return 'The GitHub CLI needs to be installed and signed in.';
    if (result.why === 'access') return 'GitHub denied access to this repository.';
    if (result.why === 'limit') return 'GitHub reached its rate limit.';
  }
  return 'GitHub could not confirm the repository total.';
}

function pullSummary(
  measure: PullMeasure,
  result: PullStats | null,
  tasks: Task[],
  range: ReturnType<typeof windowOf>,
  list: boolean,
) {
  const when = measure === 'open' ? 'now' : range.when;
  const known = new Map<number, string>();
  if (measure === 'merged') {
    for (const task of tasks) {
      const opened = task.forged?.ok && task.forged.opened;
      if (opened && opened.ok && opened.end?.as === 'merged' && range.includes(opened.end.at))
        known.set(opened.number, opened.end.at);
    }
  }
  const items = result?.ok ? result.items : [...known].map(([number, at]) => ({ number, at }));
  const total = result?.ok ? result.total : known.size;
  const noun = total === 1 ? 'PR' : 'PRs';
  const verb =
    measure === 'open'
      ? total === 1
        ? 'is open'
        : 'are open'
      : (total === 1 ? 'was ' : 'were ') + measure;
  const answer = result?.ok
    ? `GitHub shows ${total} ${noun} ${verb} ${when}.`
    : [
        unavailable(result),
        known.size
          ? `The GritShip board records ${total} merged ${noun} ${when}. Other merges may be missing.`
          : 'I can’t verify the total from the board alone.',
      ].join(' ');
  const shown = items.slice(0, list ? 100 : 5);
  const numbers = shown.map((p) => 'PR #' + p.number).join(', ');
  const detail = items
    .slice(0, 100)
    .map((p) => 'PR #' + p.number + ' ' + stamp(p.at))
    .join(', ');
  return {
    reply:
      answer +
      (numbers
        ? '\n\n' +
          numbers +
          (total > shown.length ? ' and ' + (total - shown.length) + ' more.' : '.')
        : ''),
    context:
      answer +
      (detail
        ? '\n' + (measure === 'merged' ? 'Merged' : 'Created') + ' (up to 100): ' + detail
        : ''),
  };
}

export async function chatStatus(
  project: Project,
  folder: string,
  root: string,
  messages: readonly Message[],
  read = pullStats,
  single = pullStatus,
) {
  const now = new Date(messages.at(-1)!.at);
  const q = question(messages);
  const range = windowOf(
    q.label ?? (q.measure && !q.summary ? 'last 7 days' : 'today'),
    q.asOf,
    now,
  );
  const { tasks, running } = boardOf(project.name, root);
  const facts = [
    'Local time ' +
      stamp(now.toISOString()) +
      ' (' +
      Intl.DateTimeFormat().resolvedOptions().timeZone +
      ').',
    `Full board: ${tasks.length} tasks, ${tasks.filter((t) => !t.closed).length} open now. ${range.when}: ${tasks.filter((t) => range.includes(t.added)).length} added, ${tasks.filter((t) => t.closed?.as === 'done' && range.includes(t.closed.at)).length} closed as done, ${tasks.filter((t) => t.closed?.as === 'unwanted' && range.includes(t.closed.at)).length} closed as unwanted.`,
  ];
  let reply: string | undefined;
  const github = project.repo && stateOf(folder).github;
  if (project.repo && q.number) {
    const item = github ? await single(project.repo, q.number).catch(() => null) : null;
    const name = 'PR #' + q.number;
    let info: string;
    if (item && item.number === q.number) {
      const state = !item.end
        ? 'is open.'
        : 'was ' +
          (item.end.as === 'merged' ? 'merged' : 'closed without merging') +
          ' at ' +
          stamp(item.end.at) +
          ' local time.';
      info = 'GitHub shows ' + name + ' ' + state;
    } else {
      info = github
        ? 'GitHub could not confirm the status of ' + name + '.'
        : 'GitHub is off for this project. I can’t check ' + name + ' on GitHub.';
      for (const task of tasks) {
        const opened = task.forged?.ok && task.forged.opened;
        if (opened && opened.ok && opened.number === q.number && opened.end) {
          info +=
            ' The GritShip board records ' +
            name +
            ' as ' +
            opened.end.as +
            ' at ' +
            stamp(opened.end.at) +
            ' local time.';
          break;
        }
      }
    }
    facts.push(info);
    if (
      /^(?:@helm[ ,]+)?(?:what(?:['’]s| is) the status of |status of |when (?:was|did) |did |was |is )?(?:pr|pull request)\s*#?\d+(?: (?:merged?|open|closed))?[?.!]*$/i.test(
        q.words,
      )
    )
      reply = info;
  } else if (project.repo && q.measure) {
    const result = github
      ? await read(project.repo, q.measure, range.start, range.until).catch(() => ({
          ok: false as const,
          why: 'failed' as const,
          tool: null,
        }))
      : null;
    const summary = pullSummary(q.measure, result, tasks, range, q.list);
    if (q.direct) reply = summary.reply;
    facts.push(summary.context);
  }
  if (!reply && (status.test(q.words) || q.label || q.measure)) {
    const forge = forgeOf(project.name, root);
    const beacon = beaconOf(project.name, root);
    const active = [
      running && 'Radar scan',
      forge.task && 'Forge task ' + forge.task + ' ' + (forge.step ?? ''),
      beacon.running && 'Beacon scan',
      beacon.work?.task && 'Beacon task ' + beacon.work.task,
      signalOf(project.name, root, now).running && 'Signal search',
    ].filter(Boolean);
    facts.push('Running scans and tasks now: ' + (active.join(', ') || 'none recorded'));
    if (github) {
      const sentinel = sentinelOf(project.name, root);
      if (sentinel.at && !sentinel.error) {
        const owner = sentinel.pulls.filter((p) => p.next === 'owner');
        facts.push(
          `Sentinel snapshot at ${stamp(sentinel.at)}: ${owner.length} PRs need the owner. ` +
            sentinel.pulls
              .slice(0, 20)
              .map((p) => `PR #${p.number} CI ${p.ci}, next ${p.next ?? 'unknown'}`)
              .join('. '),
        );
      }
    }
    const log = activityOf(project.name, root).filter(
      (e) => e.did !== 'note' && (e.did !== 'decided' || github) && range.includes(e.at),
    );
    facts.push(
      `Activity records for ${range.when} (up to 12 recent events):`,
      ...log.slice(0, 12).map(recent),
    );
  }
  return { context: facts.join('\n'), reply };
}
