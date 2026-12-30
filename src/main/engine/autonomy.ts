import fs from 'node:fs';
import path from 'node:path';
import {
  automatic,
  permissions,
  type Autonomy,
  type Permission,
  type Sender,
} from '../../shared/autonomy';
import { isRecord } from './ask';
import { write } from './atomic';

const file = (folder: string) => path.join(folder, 'autonomy.json');
const valid = (key: unknown): key is Permission => permissions.some((p) => p === key);

export function parseAutonomy(value: unknown): Autonomy | null {
  if (
    !isRecord(value) ||
    Object.keys(value).some((k) => !['mode', 'automatic', 'sender', 'delivery'].includes(k))
  )
    return null;
  const { mode, sender } = value;
  let choice: Autonomy;
  if (mode === 'full' && value.automatic === undefined) choice = { mode };
  else if (
    mode === 'custom' &&
    Array.isArray(value.automatic) &&
    value.automatic.length <= permissions.length &&
    value.automatic.every(valid) &&
    new Set(value.automatic).size === value.automatic.length
  ) {
    choice = { mode, automatic: value.automatic };
  } else return null;
  const delivery = value.delivery;
  if (delivery !== undefined) {
    if (delivery !== 'review' && delivery !== 'merge' && delivery !== 'direct') return null;
    if (
      choice.mode === 'custom' &&
      choice.automatic.includes('releases') !== (delivery !== 'review')
    )
      return null;
    choice.delivery = delivery;
  }
  if (sender !== undefined) {
    if (
      !automatic(choice, 'outreach') ||
      !isRecord(sender) ||
      Object.keys(sender).some((k) => !['service', 'address', 'added'].includes(k))
    )
      return null;
    const { service, address, added } = sender;
    if (
      (service !== 'gmail' && service !== 'resend') ||
      typeof address !== 'string' ||
      address.length > 254 ||
      !/^[^\s@]+@[^\s@]+$/.test(address) ||
      typeof added !== 'string' ||
      added.length > 40 ||
      !Number.isFinite(Date.parse(added))
    )
      return null;
    choice.sender = { service, address, added };
  }
  return choice;
}

// Old choices on disk retain their grant. Selecting a work mode now needs a separate route.
export function requestedAutonomy(value: unknown) {
  const choice = parseAutonomy(value);
  if (choice && !choice.delivery && automatic(choice, 'releases'))
    choice.delivery = choice.mode === 'full' ? 'review' : 'merge';
  return choice;
}

export function sameSender(a: Sender | undefined, b: Sender) {
  return a?.service === b.service && a.address === b.address && a.added === b.added;
}

export function saveAutonomy(folder: string, choice: Autonomy | 'standard') {
  if (choice === 'standard') fs.rmSync(file(folder), { force: true });
  else write(file(folder), choice);
}

/** Only absence means the original autopilot. A damaged choice grants no permissions. */
export function autonomyOf(folder: string): Autonomy | undefined {
  try {
    const choice = parseAutonomy(JSON.parse(fs.readFileSync(file(folder), 'utf8')));
    if (choice) return choice;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
  }
  return { mode: 'custom', automatic: [] };
}
