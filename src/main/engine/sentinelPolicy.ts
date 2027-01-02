import fs from 'node:fs';
import path from 'node:path';
import type { Policy, PullRequest } from '../../shared/sentinel';
import { automatic, type Autonomy } from '../../shared/autonomy';
import { autonomyOf } from './autonomy';
import { isRecord } from './ask';
import { write } from './atomic';

const file = (folder: string) => path.join(folder, 'sentinel-policy.json');

/** A release grant alone should only start Sentinel once a task has fallen back to a PR. */
export const chosen = (folder: string) => fs.existsSync(file(folder));

function parse(value: unknown): Policy | null {
  if (!isRecord(value)) return null;
  const { mode, requirePull, repairForReview, finishRepairs, finishVerified, localChecks } = value;
  if (
    typeof requirePull !== 'boolean' ||
    (repairForReview !== undefined && typeof repairForReview !== 'boolean') ||
    (finishRepairs !== undefined && typeof finishRepairs !== 'boolean') ||
    (finishVerified !== undefined && typeof finishVerified !== 'boolean') ||
    (localChecks !== undefined && typeof localChecks !== 'boolean') ||
    (mode !== 'off' && mode !== 'review' && mode !== 'assisted' && mode !== 'autonomous')
  )
    return null;
  return {
    mode,
    requirePull,
    ...(mode === 'autonomous' && repairForReview && { repairForReview: true }),
    ...(mode === 'autonomous' &&
      requirePull &&
      repairForReview &&
      finishRepairs && {
        finishRepairs: true,
        ...(finishVerified && { finishVerified: true, ...(localChecks && { localChecks: true }) }),
      }),
  };
}

/** This grants a local verification attempt only. A normal merge still needs green CI, except for
 * GritShip's own PR in a project with full autonomy. */
export function useLocalChecks(pr: PullRequest, settings: Policy) {
  return !!(
    settings.localChecks &&
    settings.finishVerified &&
    settings.finishRepairs &&
    settings.repairForReview &&
    settings.requirePull &&
    settings.mode === 'autonomous' &&
    pr.main &&
    !pr.fork &&
    !pr.draft &&
    pr.branch !== pr.target &&
    pr.method &&
    (pr.approval === 'none' || pr.approval === 'approved') &&
    ((pr.ciUnavailable === 'absent' && pr.ci === 'missing' && pr.merge === 'clean') ||
      (pr.ciUnavailable === 'billing' && pr.ci === 'failed' && pr.merge === 'blocked'))
  );
}

/** An explicit release grant covers PR fallback when the default branch rejects direct pushes. */
export function fallback(folder: string) {
  const choice = autonomyOf(folder);
  return !!choice && choice.delivery !== 'direct' && automatic(choice, 'releases');
}

export function policy(folder: string): Policy {
  try {
    const saved = parse(JSON.parse(fs.readFileSync(file(folder), 'utf8')));
    if (saved) return saved;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      return { mode: fallback(folder) ? 'autonomous' : 'off', requirePull: false };
  }
  // A damaged switch must never restore direct pushes or enable writes.
  return { mode: 'off', requirePull: true };
}

export function routeDelivery(folder: string, choice: Autonomy | undefined, creating = false) {
  if (!creating && !choice?.delivery) return;
  const prior = creating ? { mode: 'off' as const, requirePull: true } : policy(folder);
  if (choice?.delivery === 'merge')
    savePolicy(folder, { ...prior, mode: 'autonomous', requirePull: true });
  else if (choice?.delivery === 'direct') savePolicy(folder, { ...prior, requirePull: false });
  else if (creating || choice?.delivery === 'review')
    savePolicy(folder, { ...prior, requirePull: true });
}

export function savePolicy(folder: string, value: unknown) {
  const next = parse(value);
  if (!next) throw new Error('Choose a valid Sentinel mode and routing setting.');
  write(file(folder), next);
}
