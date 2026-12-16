export const MEAL_SLOTS = ['BF', 'LUNCH', 'DINNER', 'MID_DAY_SNACK'] as const;
export type MealSlot = (typeof MEAL_SLOTS)[number];

export const DIET_TYPES = ['REGULAR', 'HEALTH_CONSCIOUS'] as const;
export type DietType = (typeof DIET_TYPES)[number];

export const UNITS = ['g', 'ml', 'pcs'] as const;
export type Unit = (typeof UNITS)[number];

export const REPLENISHMENT_STATUSES = ['PENDING', 'ADDED'] as const;
export type ReplenishmentStatus = (typeof REPLENISHMENT_STATUSES)[number];

/** Tags are free-form; these are the ones the seed data uses. */
export const COMMON_TAGS = [
  'HIGH_PROTEIN',
  'NO_CARBS',
  'KETO',
  'EGG',
  'PANEER',
  'VEGETARIAN',
  'NON_VEG',
  'HIGH_FIBER',
  'LIGHT',
  'QUICK',
  'SIDE',
] as const;

export const DEFAULT_REORDER_THRESHOLD_RATIO = 0.15;

/** Sanity limits, so a typo like 5000000 g is rejected instead of stored. */
export const MAX_QUANTITY = 1_000_000;
export const MAX_BASE_SERVINGS = 100;
export const MAX_AGE_SCALING_FACTOR = 5;

export function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (values as readonly string[]).includes(value);
}
