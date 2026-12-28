// The reviewer has no file tools. Give it a few lines around the edit and the
// places the task cites, never the mutable checkout or paths supplied by a PR body.
import fs from 'node:fs';
import path from 'node:path';
import type { Task } from '../../shared/board';
import type { Revision } from '../../shared/sentinel';
import { generated, guarded } from './diffGate';
import { halted } from './exec';
import { inClone, withCloneLock } from './git';
import { redact } from './redact';
import { leaksIn } from './secrets';
import { oid } from './sentinelGit';

const source = (file: string) =>
  file.length <= 240 &&
  /^(?:[\w-][\w.-]*\/)*[\w-][\w.-]*\.(?:[cm]?[jt]sx?|html?|css|mdx?|vue|svelte|py|rb|php|go|rs|java|kt|swift|cs)$/i.test(
    file,
  ) &&
  !guarded(file) &&
  !generated(file) &&
  !/secret|credential|password|private[-_]?key/i.test(file);

export async function excerpts(folder: string, pr: Revision, task: Task, patch: string) {
  const made = task.forged;
  const clone = path.join(folder, 'repo');
  if (
    !made?.ok ||
    !made.pushed?.ok ||
    made.pushed.commit !== pr.head ||
    !oid(pr.head) ||
    !oid(pr.base)
  )
    return '';
  const added = patch
    .split('\n')
    .filter((row) => row.startsWith('+'))
    .map((row) => row.slice(1).trim());
  const changed = new Set(
    made.files
      .map((f) => f.path)
      .filter(source)
      .slice(0, 4),
  );
  const targets = new Map<string, number | string>();
  // A documentation change often adds the link but not the destination heading.
  for (const [, route, id] of added
    .join('\n')
    .matchAll(/["']\/([\w/-]{1,120})#([\w-]{1,80})["']/g)) {
    if (!route || !id || targets.size >= 4) break;
    const page = route.replace(/\/$/, '') + '/index.html';
    for (const file of [page, 'site/' + page]) if (source(file)) targets.set(file, id);
  }
  for (const words of [task.evidence, task.done, task.todo]) {
    for (const [, file, line] of words.matchAll(
      /(?:^|[\s`'"(])([\w./-]{1,240})(?::|#L|,? line )(\d{1,6})/g,
    )) {
      if (targets.size >= 12) break;
      if (file && source(file)) targets.set(file, Number(line));
    }
  }
  const paths = [...new Set([...changed, ...targets.keys()])];
  if (!paths.length) return '';
  return withCloneLock(clone, async () => {
    if (
      !fs.lstatSync(clone, { throwIfNoEntry: false })?.isDirectory() ||
      !fs.lstatSync(path.join(clone, '.git'), { throwIfNoEntry: false })?.isDirectory()
    )
      return '';
    const read = async (args: string[]) => {
      if (halted()) return '';
      const result = await inClone(clone, args, 5000, {
        plain: true,
        env: { GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_LITERAL_PATHSPECS: '1' },
      });
      return result.code === 0 ? result.out : '';
    };
    const blobs = async (commit: string) => {
      const result = new Map<string, string>();
      const tree = await read(['ls-tree', '-l', '-z', commit, '--', ...paths]);
      for (const row of tree.split('\0')) {
        const entry = /^100(?:644|755) blob ([a-f0-9]{40}) +(\d+)\t(.+)$/.exec(row);
        if (entry && Number(entry[2]) <= 128 * 1024 && paths.includes(entry[3]!))
          result.set(entry[3]!, entry[1]!);
      }
      return result;
    };
    const head = await blobs(pr.head);
    const base = targets.size ? await blobs(pr.base) : new Map<string, string>();
    const lines = new Set(added.filter((text) => text.length >= 8));
    let result = '';
    let count = 0;
    for (const file of paths) {
      const blob = head.get(file);
      // A reference outside the change must agree on both sides. Never present
      // an excerpt from an older branch as evidence of the current base.
      if (!blob || (!changed.has(file) && base.get(file) !== blob)) continue;
      const text = await read(['cat-file', 'blob', blob]);
      if (!text || /[\0\ufffd]/.test(text) || redact(text) !== text || leaksIn(text, 'code').length)
        continue;
      const rows = text.split('\n');
      const target = targets.get(file);
      const index =
        typeof target === 'number'
          ? target - 1
          : target
            ? rows.findIndex(
                (row) => row.includes('id="' + target + '"') || row.includes("id='" + target + "'"),
              )
            : rows.findIndex((row) => lines.has(row.trim()));
      if (index < 0 || index >= rows.length) continue;
      let start = Math.max(0, index - 8);
      while (start < index && rows.slice(start, index + 1).join('\n').length > 1200) start++;
      const snippet = rows.slice(start, index + 12).join('\n');
      const end = snippet.length <= 1800 ? snippet.length : snippet.lastIndexOf('\n', 1800);
      if (end < 1 || end < rows.slice(start, index + 1).join('\n').length) continue;
      result +=
        file +
        ':' +
        (start + 1) +
        (changed.has(file) ? ' (PR head)' : ' (same on head and base)') +
        '\n' +
        snippet.slice(0, end) +
        '\n\n';
      if (++count === 4) break;
    }
    return result.slice(0, 8000);
  }).catch(() => '');
}
