import { dialog } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { target } from './engine/project';

/** The GitHub address of the remote `origin` of a folder, read without running git. */
export function originFromFolder(folder: string): string | null {
  let text: string;
  try {
    text = fs.readFileSync(path.join(folder, '.git', 'config'), 'utf8');
  } catch {
    return null;
  }
  let inOrigin = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('[')) {
      inOrigin = /^\[remote\s+"origin"\]$/i.test(line);
      continue;
    }
    if (!inOrigin) continue;
    const match = /^url\s*=\s*(.+)$/i.exec(line);
    if (!match?.[1]) continue;
    // `target` takes no address with a sign-in in it, and git can keep one there.
    const parsed = target(match[1].trim().replace(/^(https?:\/\/)[^/@]*@/i, '$1'));
    // Git fetches from the first URL even when origin has several.
    if (parsed.kind !== 'repo') return null;
    return `https://github.com/${parsed.owner}/${parsed.repo}`;
  }
  return null;
}

export async function pickGitFolder(): Promise<
  { ok: true; url: string } | { ok: false; cancelled?: true; why?: string }
> {
  const picked = await dialog.showOpenDialog({
    title: 'Choose a local GitHub repository folder',
    properties: ['openDirectory'],
  });
  if (picked.canceled || !picked.filePaths[0]) return { ok: false, cancelled: true };
  const url = originFromFolder(picked.filePaths[0]);
  if (!url) {
    return {
      ok: false,
      why: 'GritShip could not read a GitHub origin in that folder. Paste a GitHub link or website URL instead.',
    };
  }
  return { ok: true, url };
}
