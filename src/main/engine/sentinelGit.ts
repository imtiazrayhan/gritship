// A fixed set of GitHub requests through the owner's gh. No branch, title or model
// output is ever used as a command, URL, GraphQL selection or merge argument.
import type { PullRequest, Revision } from '../../shared/sentinel';
import { isRecord } from './ask';
import { json } from './audit';
import { isDate } from './board';
import { exec, halted } from './exec';
import { visible } from './fence';
import { line } from './profile';
import { target } from './project';
import { find, START } from './pull';
import { redact } from './redact';

const LONG = 10_000_000;
const invalid = () =>
  new Error('GitHub returned incomplete pull request data. Refresh to try again.');
const count = (x: unknown): x is number =>
  typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
export const oid = (x: unknown): x is string => typeof x === 'string' && /^[a-f0-9]{40}$/.test(x);
export const numbered = (x: unknown): x is number => count(x) && x > 0 && x <= 2147483647;
const clean = (value: unknown, max: number) => line(redact(visible(value)), max);

export interface Remote extends PullRequest {
  /** Present only for a single commit directly on the live base. */
  tree?: string;
  body: string;
  state: 'OPEN' | 'MERGED' | 'CLOSED';
  mergedAt?: string;
  mergeCommit?: string;
}

const fields = `
  number state mergedAt mergeCommit { oid } title body author { login } headRefName headRefOid
  baseRefName baseRefOid baseRef { name target { oid } }
  headRef { target { ... on Commit { oid tree { oid } parents(first: 1) { totalCount nodes { oid } } } } }
  isCrossRepository isDraft changedFiles additions deletions mergeStateStatus mergeable
  statusCheckRollup { state contexts { totalCount } }
  reviewDecision latestOpinionatedReviews(first: 50) { totalCount nodes { state } }
`;

function approval(pr: Record<string, unknown>): PullRequest['approval'] {
  const r = pr.latestOpinionatedReviews;
  if (
    !isRecord(r) ||
    !Array.isArray(r.nodes) ||
    r.nodes.length !== r.totalCount ||
    r.nodes.some(
      (n: unknown) =>
        !isRecord(n) ||
        !['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].some((value) => value === n.state),
    )
  )
    return 'unknown';
  if (
    pr.reviewDecision === 'CHANGES_REQUESTED' ||
    r.nodes.some((n: unknown) => isRecord(n) && n.state === 'CHANGES_REQUESTED')
  )
    return 'changes';
  if (pr.reviewDecision === 'REVIEW_REQUIRED') return 'required';
  if (pr.reviewDecision === 'APPROVED') return 'approved';
  return pr.reviewDecision === null ? 'none' : 'unknown';
}

function checks(rollup: unknown): PullRequest['ci'] {
  if (
    !isRecord(rollup) ||
    !isRecord(rollup.contexts) ||
    !count(rollup.contexts.totalCount) ||
    !rollup.contexts.totalCount
  )
    return 'missing';
  if (rollup.state === 'SUCCESS') return 'passed';
  return rollup.state === 'FAILURE' || rollup.state === 'ERROR' ? 'failed' : 'pending';
}

function status(pr: Record<string, unknown>): PullRequest['merge'] {
  if (pr.mergeable === 'CONFLICTING' || pr.mergeStateStatus === 'DIRTY') return 'conflicts';
  if (pr.mergeStateStatus === 'BEHIND') return 'behind';
  if (pr.mergeable !== 'MERGEABLE' || pr.mergeStateStatus === 'UNKNOWN') return 'unknown';
  return pr.mergeStateStatus === 'CLEAN' ? 'clean' : 'blocked';
}

function parse(row: unknown, repo: Record<string, unknown>): Remote {
  if (!isRecord(row)) throw invalid();
  const {
    number,
    headRefOid: head,
    baseRefOid,
    baseRef,
    headRefName: branch,
    baseRefName: to,
    isCrossRepository: fork,
    isDraft: draft,
    changedFiles: files,
    additions,
    deletions,
    state,
  } = row;
  if (
    !numbered(number) ||
    !oid(head) ||
    !oid(baseRefOid) ||
    typeof fork !== 'boolean' ||
    typeof draft !== 'boolean' ||
    !count(files) ||
    !count(additions) ||
    !count(deletions) ||
    typeof branch !== 'string' ||
    !branch ||
    typeof to !== 'string' ||
    !to ||
    typeof row.title !== 'string' ||
    typeof row.body !== 'string' ||
    (state !== 'OPEN' && state !== 'MERGED' && state !== 'CLOSED')
  )
    throw invalid();
  // The recorded baseRefOid can predate later pushes to the target branch.
  // Only a closed PR may outlive its target and use the historical commit.
  let base = baseRefOid;
  if (state === 'OPEN') {
    if (
      !isRecord(baseRef) ||
      baseRef.name !== to ||
      !isRecord(baseRef.target) ||
      !oid(baseRef.target.oid)
    )
      throw invalid();
    base = baseRef.target.oid;
  }
  const primary = repo.defaultBranchRef;
  const tip = isRecord(row.headRef) && row.headRef.target;
  const tree =
    clean(branch, 255) === branch &&
    isRecord(tip) &&
    tip.oid === head &&
    isRecord(tip.tree) &&
    oid(tip.tree.oid) &&
    isRecord(tip.parents) &&
    tip.parents.totalCount === 1 &&
    Array.isArray(tip.parents.nodes) &&
    tip.parents.nodes.length === 1 &&
    isRecord(tip.parents.nodes[0]) &&
    tip.parents.nodes[0].oid === base &&
    tip.tree.oid;
  return {
    number,
    ...(tree && { tree }),
    head,
    base,
    branch: clean(branch, 255),
    target: clean(to, 255),
    fork,
    draft,
    files,
    additions,
    deletions,
    state,
    ...(state === 'MERGED' && isDate(row.mergedAt)
      ? { mergedAt: new Date(row.mergedAt).toISOString() }
      : {}),
    ...(state === 'MERGED' && isRecord(row.mergeCommit) && oid(row.mergeCommit.oid)
      ? { mergeCommit: row.mergeCommit.oid }
      : {}),
    main: isRecord(primary) && primary.name === to && clean(to, 255) === to,
    title: clean(row.title, 256),
    body: clean(row.body, 4000),
    author: isRecord(row.author) ? clean(row.author.login, 100) || 'unknown' : 'unknown',
    ci: checks(row.statusCheckRollup),
    approval: approval(row),
    merge: status(row),
    method:
      repo.mergeCommitAllowed === true
        ? 'merge'
        : repo.squashMergeAllowed === true
          ? 'squash'
          : repo.rebaseMergeAllowed === true
            ? 'rebase'
            : null,
  };
}

export const incompleteDiff =
  'GitHub did not provide a complete text diff. Review this PR on GitHub.';

/** Use immutable commits even if the branch changes between the list and the review.
 * A missing file, a binary, or a patch truncated by GitHub is never a clean review. */
function comparison(
  result: unknown,
  pr: PullRequest,
  pins?: ReadonlyMap<string, string>,
  verified?: ReadonlyMap<string, string>,
) {
  const partial = () => new Error(incompleteDiff);
  if (
    !isRecord(result) ||
    !isRecord(result.base_commit) ||
    result.base_commit.sha !== pr.base ||
    !Array.isArray(result.files) ||
    !pr.files ||
    pr.files !== result.files.length
  )
    throw partial();
  let plus = 0,
    minus = 0;
  const parts: string[] = [];
  const changes: string[] = [];
  let disabled = false;
  const remaining = new Map(pins);
  for (const file of result.files as unknown[]) {
    if (
      isRecord(file) &&
      typeof file.filename === 'string' &&
      oid(file.sha) &&
      remaining.get(file.filename) === file.sha &&
      file.status === 'added' &&
      file.additions === 0 &&
      file.deletions === 0 &&
      file.patch === undefined
    ) {
      remaining.delete(file.filename);
      changes.push(file.filename);
      parts.push(JSON.stringify(['added', file.filename, 'Verified binary and license']));
      continue;
    }
    if (
      !isRecord(file) ||
      typeof file.filename !== 'string' ||
      !file.filename ||
      typeof file.patch !== 'string' ||
      !file.patch ||
      !count(file.additions) ||
      !count(file.deletions) ||
      !['added', 'modified', 'removed', 'renamed', 'copied', 'changed'].includes(
        String(file.status),
      ) ||
      (file.status === 'renamed' && typeof file.previous_filename !== 'string') ||
      (file.patch.match(/^\+/gm)?.length ?? 0) !== file.additions ||
      (file.patch.match(/^-/gm)?.length ?? 0) !== file.deletions
    )
      throw partial();
    plus += file.additions;
    minus += file.deletions;
    if (verified) {
      // Scan paths and changed lines, while still showing the reader the entire diff.
      changes.push(JSON.stringify([file.previous_filename, file.filename]));
      if (!(file.status === 'added' && oid(file.sha) && verified.get(file.filename) === file.sha)) {
        let edits = file.patch
          .split('\n')
          .filter((line) => /^[+-]/.test(line))
          .join('\n');
        if (/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file.filename)) {
          edits = edits.replace(
            /^([+-][ \t]*const \w+ = path\.dirname\((?:load|require)\.resolve\(['"][\w@.-]+(?:\/[\w.-]+)*\/)package\.json(['"]\)\);)$/gm,
            '$1metadata$2',
          );
          // A platform-specific case can keep its guard. The independent reader
          // must still confirm the behaviour is tested on every supported path.
          const guards = (sign: string, kind: string) =>
            edits.split('\n').filter((line) => line.startsWith(sign) && line.includes('.' + kind))
              .length;
          if (
            ['skipIf', 'runIf'].some((kind) => guards('+', kind) > guards('-', kind)) ||
            /^\+.*\.(?:skipIf|runIf)\s*\(\s*(?:true|false|[01])\s*\)/m.test(edits) ||
            /^\+.*(?:\.(?:skip|only|todo|fails)\b|\b(?:xit|xtest|xdescribe|fit|fdescribe)\s*\(|istanbul ignore|c8 ignore|v8 ignore)/m.test(
              edits,
            )
          )
            disabled = true;
        }
        changes.push(
          edits.replace(
            /^([+-][ \t]*const \w+ = )process\.env(?=(?:\.[A-Z_][A-Z0-9_]*|\[['"][A-Z_][A-Z0-9_]*['"]\])[ \t]*[!=]==)/gm,
            '$1process',
          ),
        );
      }
    }
    parts.push(
      JSON.stringify([file.status, file.previous_filename, file.filename]) + '\n' + file.patch,
    );
  }
  if (remaining.size || plus !== pr.additions || minus !== pr.deletions) throw partial();
  const patch = parts.join('\n\n');
  if (patch.length > 60_000)
    throw new Error('This diff exceeds the 60,000 character review limit. Review it on GitHub.');
  const safe = redact(patch);
  const sensitive =
    /auth|password|session|sign[-_ ]?(?:up|in)|log[-_ ]?in|oauth|permission|credential|secret|token|api[-_ ]?key|payment|checkout|billing|stripe|refund|paypal|charge|subscription|migrat|schema|database|\.sql\b|prisma|supabase|terraform|infra|docker|\.github|workflow|\.env\b|deploy|vercel\.json|netlify|kubernetes|package(?:-lock)?\.json|\.lock\b|\.ya?ml\b|\.tf\b|\.sh\b/i;
  // An ordinary property read is not a dotenv file. Keep the variable name
  // in the scan, and never exempt filenames, computed keys or assignments.
  const scan = (verified ? changes.join('\n') : patch).replace(
    /^([+ -](?:.*(?:[=(,:?]|\breturn\b))?[ \t]*)process\.env(?=(?:\.[A-Z_][A-Z0-9_]*|\[['"][A-Z_][A-Z0-9_]*['"]\])[ \t]*(?:[;),}\]]|(?:\|\||&&|\?\?)(?!=)|$))/gm,
    '$1process',
  );
  const inspect = (!verified && !!pins?.size) || disabled || safe !== patch || sensitive.test(scan);
  return {
    patch: safe,
    owner: result.behind_by !== 0 || inspect,
    ...(!inspect &&
      count(result.behind_by) &&
      result.behind_by > 0 && { behindOnly: true as const }),
  };
}

export function github(repo: string, bin = find()) {
  const to = target(repo);
  if (to.kind !== 'repo') throw invalid();
  const { owner, repo: name } = to;
  async function api(args: string[], input?: string) {
    if (!bin) throw new Error('Install the GitHub CLI (gh) and sign in to review pull requests.');
    if (halted()) throw new Error('Sentinel was stopped.');
    const did = await exec(bin, args, { ...START, last: LONG, input });
    if (did.code !== 0)
      throw new Error(
        did.code === 4
          ? 'Sign in with gh auth login first.'
          : 'GitHub could not confirm the request. Check access, repository rules and network, then refresh.',
      );
    if (did.out.length >= LONG) throw invalid();
    return json(did.out);
  }
  async function query(which: number | null, after: string | null = null) {
    if (which !== null && !numbered(which)) throw invalid();
    const many = which === null;
    const query = `query($owner:String!,$name:String!,${many ? '$after:String' : '$number:Int!'}){
      repository(owner:$owner,name:$name){
        nameWithOwner defaultBranchRef { name } mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed
        ${
          many
            ? `pullRequests(first:50,after:$after,states:[OPEN],orderBy:{field:CREATED_AT,direction:ASC}){
          pageInfo { hasNextPage endCursor } nodes { ${fields} }
        }`
            : `pullRequest(number:$number){ ${fields} }`
        }
      }
    }`;
    const variables = { owner, name, ...(many ? { after } : { number: which }) };
    const result = await api(
      ['api', 'graphql', '--input', '-'],
      JSON.stringify({ query, variables }),
    );
    if (
      !isRecord(result) ||
      result.errors ||
      !isRecord(result.data) ||
      !isRecord(result.data.repository)
    )
      throw invalid();
    const project = result.data.repository;
    if (
      typeof project.nameWithOwner !== 'string' ||
      project.nameWithOwner.toLowerCase() !== `${owner}/${name}`.toLowerCase()
    )
      throw invalid();
    return project;
  }
  return {
    async list(): Promise<Remote[]> {
      const rows = new Map<number, Remote>();
      const seen = new Set<string>();
      let cursor: string | null = null;
      for (;;) {
        const project = await query(null, cursor);
        const page = project.pullRequests;
        if (!isRecord(page) || !Array.isArray(page.nodes) || !isRecord(page.pageInfo))
          throw invalid();
        for (const node of page.nodes as unknown[]) {
          const pr = parse(node, project);
          if (pr.state !== 'OPEN') throw invalid();
          rows.set(pr.number, pr);
        }
        const { hasNextPage, endCursor } = page.pageInfo;
        if (hasNextPage === false) return [...rows.values()];
        if (
          hasNextPage !== true ||
          typeof endCursor !== 'string' ||
          !endCursor ||
          seen.has(endCursor)
        )
          throw invalid();
        cursor = endCursor;
        seen.add(cursor);
      }
    },
    async view(number: number) {
      const project = await query(number);
      const pr = parse(project.pullRequest, project);
      if (pr.number !== number) throw invalid();
      return pr;
    },
    async diff(
      pr: PullRequest,
      pins?: ReadonlyMap<string, string>,
      verified?: ReadonlyMap<string, string>,
    ) {
      if (!oid(pr.head) || !oid(pr.base)) throw invalid();
      const result = await api([
        'api',
        '--method',
        'GET',
        `repos/${owner}/${name}/compare/${pr.base}...${pr.head}?per_page=1`,
      ]);
      return comparison(result, pr, pins, verified);
    },
    async merge(pr: Revision, method: PullRequest['method']) {
      if (
        !numbered(pr.number) ||
        !oid(pr.head) ||
        (method !== 'merge' && method !== 'squash' && method !== 'rebase')
      )
        throw invalid();
      // No queue, auto-merge or admin override. GitHub rejects a different head at write time.
      const result = await api([
        'api',
        '--method',
        'PUT',
        `repos/${owner}/${name}/pulls/${pr.number}/merge`,
        '-f',
        `sha=${pr.head}`,
        '-f',
        `merge_method=${method}`,
      ]);
      if (!isRecord(result) || result.merged !== true || !oid(result.sha))
        throw new Error('Merge unconfirmed. Check GitHub before trying again.');
      return result.sha;
    },
  };
}
