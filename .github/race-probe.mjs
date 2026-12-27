import { execFileSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const off = process.argv[2] === 'off'; const until = Date.now() + 25_000; let n = 0; const seen = {};
while (Date.now() < until && n < 400) {
  n++;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'race-probe-'));
  const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' });
  git('init', '--quiet'); git('config', 'user.name', 'T'); git('config', 'user.email', 't@example.com'); git('config', 'commit.gpgsign', 'false');
  if (off) git('config', 'maintenance.auto', 'false');
  fs.writeFileSync(path.join(dir, 'README.md'), 'x'); git('add', '-A'); git('commit', '--quiet', '-m', 'first');
  const o = path.join(dir, '.git/objects');
  try { fs.rmSync(o, { recursive: true }); fs.mkdirSync(o); } catch (e) { const k = `${e.syscall} ${e.code}`; seen[k] = (seen[k] ?? 0) + 1; }
  await new Promise((r) => setTimeout(r, 15)); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
console.log(`node ${process.version} maintenance.auto ${off ? 'false  ' : 'default'}: ${n} tries, errors ${JSON.stringify(seen)}`);
