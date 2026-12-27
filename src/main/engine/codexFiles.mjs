// This runs in its own Node process, with only a pipe to Codex. Its directory is empty
// of project files. The job, never the model, names the roots and the allowed tools.
/* global process, Buffer, TextDecoder */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const { root, guides, tools } = JSON.parse(process.argv[2]);
const text = { type: 'string' };
const file = { path: text };
const definitions = [
  ['Glob', 'List the direct children of a directory. Use . for the project root.', file],
  [
    'Grep',
    'Find a literal string under a directory. Use . for the project root.',
    { ...file, query: text },
  ],
  [
    'Read',
    'Read a text file starting at a character offset (0 for the start).',
    { ...file, offset: { type: 'integer', minimum: 0 } },
  ],
  [
    'Edit',
    'Replace one exact, unique passage in an existing text file.',
    { ...file, before: text, after: text },
  ],
  ['Write', 'Create a new text file and any missing directories.', { ...file, text }],
]
  .filter(([name]) => tools.includes(name))
  .map(([name, description, properties]) => ({
    name,
    description,
    inputSchema: {
      type: 'object',
      properties,
      required: Object.keys(properties),
      additionalProperties: false,
    },
  }));

const MAX = 2 * 1024 * 1024;
const PAGE = 32_000;

// Also closed under another case on the usual Mac filesystem. No link, socket, device
// or second name for a file can give access to something outside the job.
const closed =
  /^(?:\.{1,2}|\.git|\.codex|\.agents|\.claude|\.gemini|\.env(?:\..*)?|\.npmrc|\.netrc|\.git-credentials|\.pypirc)$/i;
const valid = (name) => name && !closed.test(name) && !/\p{Cc}/u.test(name);
const regular = (stat) => stat?.isFile() && stat.nlink === 1 && stat.size <= MAX;

function locate(name, tool) {
  if (typeof name !== 'string' || !name || name.length > 4096) throw Error();
  const base = path.isAbsolute(name)
    ? [root, ...(tool === 'Read' ? guides : [])].find((dir) => name.startsWith(dir + '/'))
    : root;
  if (!base || !fs.lstatSync(base).isDirectory()) throw Error();
  if (name === '.') return base;
  const parts = (path.isAbsolute(name) ? name.slice(base.length + 1) : name).split('/');
  if (parts.length > 80 || !parts.every(valid)) throw Error();
  let at = base;
  for (const part of parts.slice(0, -1)) {
    at = path.join(at, part);
    const stat = fs.lstatSync(at, { throwIfNoEntry: false });
    if (!stat && tool === 'Write') fs.mkdirSync(at);
    else if (!stat?.isDirectory()) throw Error();
  }
  return path.join(at, parts.at(-1));
}

function read(at, edit = false) {
  if (!regular(fs.lstatSync(at))) throw Error();
  const fd = fs.openSync(
    at,
    fs.constants.O_NOFOLLOW | (edit ? fs.constants.O_RDWR : fs.constants.O_RDONLY),
  );
  try {
    if (!regular(fs.fstatSync(fd))) throw Error();
    const content = fs.readFileSync(fd);
    if (content.includes(0)) throw Error();
    const body = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(content);
    if (!edit) return body;
    const { before, after } = edit;
    if (typeof before !== 'string' || !before || typeof after !== 'string') throw Error();
    const start = body.indexOf(before);
    if (start < 0 || body.lastIndexOf(before) !== start) return null;
    const next = body.slice(0, start) + after + body.slice(start + before.length);
    const bytes = Buffer.from(next);
    if (bytes.length > MAX || bytes.includes(0)) throw Error();
    let n = 0;
    while (n < bytes.length) n += fs.writeSync(fd, bytes, n, bytes.length - n, n);
    fs.ftruncateSync(fd, n);
    return 'Edited';
  } finally {
    fs.closeSync(fd);
  }
}

function list(at, query) {
  if (query !== undefined && (typeof query !== 'string' || !query || query.length > 512))
    throw Error();
  const pending = [at];
  let seen = 0;
  let left = 16 * 1024 * 1024;
  let out = '';
  for (const dir of pending) {
    if (!fs.lstatSync(dir).isDirectory()) throw Error();
    const entries = fs.opendirSync(dir);
    try {
      for (let entry; (entry = entries.readSync());) {
        if (++seen > 20000 || out.length >= PAGE) return out.slice(0, PAGE) + '\n[truncated]';
        if (!valid(entry.name) || entry.name === 'node_modules') continue;
        const child = path.join(dir, entry.name);
        const name = path.relative(root, child);
        if (entry.isDirectory()) {
          if (query) pending.push(child);
          else out += name + '/\n';
        } else if (entry.isFile()) {
          if (!query) out += name + '\n';
          else {
            const stat = fs.lstatSync(child);
            if (!regular(stat)) continue;
            if ((left -= stat.size) < 0) return out + '\n[truncated]';
            let body;
            try {
              body = read(child);
            } catch {
              continue;
            }
            const index = body.indexOf(query);
            if (index >= 0) out += name + ' at offset ' + index + '\n';
          }
        }
      }
    } finally {
      entries.closeSync();
    }
  }
  return out || '(none)';
}

function call({ name, arguments: args }) {
  if (!definitions.some((tool) => tool.name === name)) throw Error();
  const at = locate(args.path, name);
  if (name === 'Glob') return list(at);
  if (name === 'Grep' && typeof args.query === 'string') return list(at, args.query);
  if (name === 'Read' && Number.isSafeInteger(args.offset) && args.offset >= 0) {
    const body = read(at);
    const end = args.offset + PAGE;
    return (
      body.slice(args.offset, end) + (body.length > end ? '\n[more at offset ' + end + ']' : '')
    );
  }
  if (name === 'Edit') return read(at, args);
  if (
    name === 'Write' &&
    typeof args.text === 'string' &&
    Buffer.byteLength(args.text) <= MAX &&
    !args.text.includes('\0')
  ) {
    fs.writeFileSync(at, args.text, { flag: 'wx' });
    return 'Created';
  }
  throw Error();
}

function reply({ method, params }) {
  if (method === 'initialize')
    return {
      result: {
        protocolVersion: '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'gritship', version: '1.0.0' },
      },
    };
  if (method === 'ping') return { result: {} };
  if (method === 'tools/list') return { result: { tools: definitions } };
  if (method !== 'tools/call') return { error: { code: -32601, message: 'Method not found' } };
  let answer;
  try {
    answer = call(params);
  } catch {
    // Filesystem errors can include absolute paths outside the project.
  }
  return {
    result: {
      isError: answer == null,
      content: [{ type: 'text', text: answer ?? 'Refused. Check the path, size and exact text.' }],
    },
  };
}

for await (const line of readline.createInterface({ input: process.stdin })) {
  if (line.length > MAX * 2) break;
  let request;
  try {
    request = JSON.parse(line);
  } catch {
    continue;
  }
  const id = request?.id;
  if (typeof id !== 'string' && !Number.isSafeInteger(id)) continue;
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...reply(request) }) + '\n');
}
