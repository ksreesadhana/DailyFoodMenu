import type { DietType, MealSlot } from './types';

export const MEAL_SLOT_LABELS: Record<MealSlot, string> = {
  BF: 'Breakfast',
  LUNCH: 'Lunch',
  DINNER: 'Dinner',
  MID_DAY_SNACK: 'Mid-day snack',
};

export const DIET_TYPE_LABELS: Record<DietType, string> = {
  REGULAR: 'Regular',
  HEALTH_CONSCIOUS: 'Health conscious',
};

/** The dietary and ingredient tags offered as one-click choices on the dish form. */
export const PRESET_TAGS = ['HIGH_PROTEIN', 'NO_CARBS', 'KETO', 'EGG', 'PANEER'];

const TAG_LABELS: Record<string, string> = {
  HIGH_PROTEIN: 'Protein focused',
  NO_CARBS: 'No carbs',
  KETO: 'Keto',
  EGG: 'Egg recipe',
  PANEER: 'Paneer based',
};

export function tagLabel(tag: string): string {
  return TAG_LABELS[tag] ?? humanize(tag);
}

/** Mirrors the server: "Kid friendly" -> "KID_FRIENDLY". Empty when nothing usable is left. */
export function normalizeTag(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[^A-Z0-9_]/g, '');
}

/** KID_FRIENDLY -> "Kid friendly" */
export function humanize(value: string): string {
  const text = value.replaceAll('_', ' ').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function quantity(value: number, unit: string): string {
  const rounded = Math.round(value * 100) / 100;
  return `${rounded.toLocaleString()} ${unit}`;
}
