import type { Connection } from './mail';

export const workAreas = [
  'features',
  'bugs',
  'security',
  'performance',
  'onboarding',
  'documentation',
  'seo',
  'retention',
  'growth',
] as const;

export type WorkArea = (typeof workAreas)[number];
export const permissions = [...workAreas, 'social', 'outreach', 'releases'] as const;
export type Permission = (typeof permissions)[number];

export const labels: Record<Permission, string> = {
  features: 'New features',
  bugs: 'Bug fixes',
  security: 'Security fixes',
  performance: 'Performance improvements',
  onboarding: 'Product onboarding',
  documentation: 'Documentation',
  seo: 'SEO and new pages',
  retention: 'User retention',
  growth: 'Growth and conversion',
  social: 'Social media posts',
  outreach: 'Send outreach emails',
  releases: 'Release updates to main',
};

/** The daily permission for a project stays independent of how many leads Signal finds. */
export const AUTO_SEND_PER_DAY = 5;

export type Sender = Pick<Connection, 'service' | 'address' | 'added'>;
export type Delivery = 'review' | 'merge' | 'direct';
export type Autonomy = ({ mode: 'full' } | { mode: 'custom'; automatic: Permission[] }) & {
  sender?: Sender;
  /** Absent on older projects whose release grant covered both routes. */
  delivery?: Delivery;
};

export function automatic(choice: Autonomy, permission: Permission) {
  if (permission === 'releases' && choice.delivery) return choice.delivery !== 'review';
  return choice.mode === 'full' || choice.automatic.includes(permission);
}

/** True when two choices differ in the sender of outreach and in nothing else. */
export function onlySender(a: Autonomy | undefined, b: Autonomy | undefined) {
  const rest = (choice: typeof a) => JSON.stringify({ ...choice, sender: undefined });
  return rest(a) === rest(b) && JSON.stringify(a?.sender) !== JSON.stringify(b?.sender);
}

export function toggle(choice: Autonomy, permission: Permission): Autonomy {
  return {
    mode: 'custom',
    automatic: permissions.filter((key) => automatic(choice, key) !== (key === permission)),
    ...(choice.delivery && {
      delivery:
        permission === 'releases'
          ? automatic(choice, 'releases')
            ? ('review' as const)
            : ('merge' as const)
          : choice.delivery,
    }),
    ...(choice.sender && permission !== 'outreach' && { sender: choice.sender }),
  };
}
