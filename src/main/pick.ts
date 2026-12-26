import { dialog } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { target } from './engine/project';

/**
 * Extracts a GitHub repository URL from `<folder>/.git/config`'s `[remote "origin"]` section
 * without running git or any external subprocess. Returns null if none is found or not GitHub.
 */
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
    const parsed = target(match[1].trim());
    if (parsed.kind === 'repo') {
      return `https://github.com/${parsed.owner}/${parsed.repo}`;
    }
  }
  return null;
}

/** Opens the macOS folder picker and resolves the chosen git repo's GitHub origin URL. */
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
      why: 'No GitHub origin remote was found in that folder (.git/config). Paste a GitHub link or website URL instead.',
    };
  }
  return { ok: true, url };
}
