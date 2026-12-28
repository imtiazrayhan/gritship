export const projectTypes = {
  publishing: 'Content and publishing',
  saas: 'SaaS and web apps',
  commerce: 'E-commerce',
  developer: 'Developer tools and libraries',
  other: 'Other or mixed',
};

export type ProjectType = keyof typeof projectTypes;
export function isProjectType(value: unknown): value is ProjectType {
  return typeof value === 'string' && Object.hasOwn(projectTypes, value);
}

export function projectType(
  profile?: {
    typeOverride?: ProjectType;
    classification?: { type: ProjectType };
  } | null,
) {
  return profile?.typeOverride ?? profile?.classification?.type;
}

export const briefLabels = {
  workflow: 'Core customer workflow',
  features: 'Important features',
  business: 'Business model',
  friction: 'Customer pain points',
  constraints: 'Product constraints',
  decisions: 'Decisions and reasons',
};
export type ProductBrief = Partial<Record<keyof typeof briefLabels, string>>;
export const briefKeys = Object.keys(briefLabels) as (keyof typeof briefLabels)[];
export const briefLimit = 500;
