import fs from 'node:fs';
import path from 'node:path';
import type { Policy } from '../../shared/sentinel';
import { isRecord } from './ask';
import { write } from './atomic';

const file = (folder: string) => path.join(folder, 'sentinel-policy.json');

function parse(value: unknown): Policy | null {
  if (!isRecord(value)) return null;
  const { mode, requirePull } = value;
  if (
    typeof requirePull !== 'boolean' ||
    (mode !== 'off' && mode !== 'review' && mode !== 'assisted' && mode !== 'autonomous')
  )
    return null;
  return { mode, requirePull };
}

export function policy(folder: string): Policy {
  try {
    const saved = parse(JSON.parse(fs.readFileSync(file(folder), 'utf8')));
    if (saved) return saved;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      return { mode: 'off', requirePull: false };
  }
  // A damaged switch must never restore direct pushes or enable writes.
  return { mode: 'off', requirePull: true };
}

export function savePolicy(folder: string, value: unknown) {
  const next = parse(value);
  if (!next) throw new Error('Choose a valid Sentinel mode and routing setting.');
  write(file(folder), next);
}
