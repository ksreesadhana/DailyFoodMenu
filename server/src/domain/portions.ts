/**
 * Age-based portion scaling rules. One "serving" in a recipe is a teen/adult
 * serving (multiplier 1.0); everyone else is scaled relative to that.
 *
 * To change the rules, edit this table: everything else derives from it.
 */
export const AGE_GROUPS = [
  { key: 'YOUNG_CHILD', label: 'Young child', minAge: 0, maxAge: 4, portionMultiplier: 0.4 },
  { key: 'CHILD', label: 'Child', minAge: 5, maxAge: 12, portionMultiplier: 0.7 },
  { key: 'TEEN_ADULT', label: 'Teen / adult', minAge: 13, maxAge: 64, portionMultiplier: 1.0 },
  { key: 'SENIOR', label: 'Senior', minAge: 65, maxAge: Infinity, portionMultiplier: 0.85 },
] as const;

export type AgeGroup = (typeof AGE_GROUPS)[number];
export type AgeGroupKey = AgeGroup['key'];

/** Groups that a recipe line's `age_scaling_factor` applies to. */
const AGE_SCALED_GROUPS: readonly AgeGroupKey[] = ['YOUNG_CHILD', 'CHILD', 'SENIOR'];

export function ageGroupFor(age: number): AgeGroup {
  return AGE_GROUPS.find((group) => age <= group.maxAge) ?? AGE_GROUPS[AGE_GROUPS.length - 1];
}

/** The member's manual override if set, otherwise the multiplier for their age group. */
export function effectivePortionMultiplier(age: number, override?: number | null): number {
  return override ?? ageGroupFor(age).portionMultiplier;
}

export interface PortionMember {
  age: number;
  /** Manual override; null or undefined means "use the age-group rule". */
  portion_multiplier?: number | null;
}

export interface RecipeLine {
  quantity_per_serving: number;
  age_scaling_factor: number | null;
}

/** How much of one recipe ingredient a single family member needs. */
export function quantityForMember(line: RecipeLine, member: PortionMember): number {
  const portion = effectivePortionMultiplier(member.age, member.portion_multiplier);
  const ageScaled = AGE_SCALED_GROUPS.includes(ageGroupFor(member.age).key);
  const ageFactor = ageScaled ? (line.age_scaling_factor ?? 1) : 1;
  return line.quantity_per_serving * portion * ageFactor;
}

/** How much of one recipe ingredient the whole household needs for one meal. */
export function quantityForFamily(line: RecipeLine, members: PortionMember[]): number {
  return members.reduce((total, member) => total + quantityForMember(line, member), 0);
}
