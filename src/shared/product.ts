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
