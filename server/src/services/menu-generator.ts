import { type Db, all } from '../db/connection.ts';
import type { DietType, MealSlot } from '../domain/constants.ts';
import { ageGroupFor, effectivePortionMultiplier } from '../domain/portions.ts';
import {
  type HouseholdMember,
  type ScaledIngredient,
  type ScaledIngredients,
  createPortionCalculator,
} from './portion-calculator.ts';

/** Tag that marks a dish as an accompaniment (raita, salad, chai) rather than a meal on its own. */
export const SIDE_TAG = 'SIDE';
/** Untagged dishes this simple are also treated as sides. */
const SIDE_MAX_INGREDIENTS = 3;

const MAX_COMBOS = 6;
/** Only the best-ranked mains are paired with a side. */
const MAINS_TO_PAIR = 8;

export interface MenuRequest {
  mealSlot: MealSlot;
  /** Hard filter: only dishes of this diet type. */
  dietType?: DietType;
  /** Preferred tags, e.g. HIGH_PROTEIN, KETO. */
  tags?: string[];
  /** true: a dish needs every tag. false (default): at least one, ranked by how many. */
  matchAllTags?: boolean;
  /** Compare what the meal needs against pantry stock and rank cookable options first. */
  checkStock?: boolean;
  /** Who is eating. */
  members: HouseholdMember[];
}

export interface MenuDish {
  id: number;
  name: string;
  meal_slots: MealSlot[];
  diet_type: DietType;
  tags: string[];
  is_side: boolean;
}

export interface ShortIngredient {
  ingredient_id: number;
  name: string;
  unit: string;
  required_quantity: number;
  available_quantity: number;
  shortfall: number;
}

export interface MenuOption {
  /** Stable identifier: the dish ids joined with "-" */
  key: string;
  kind: 'SINGLE' | 'COMBO';
  dishes: MenuDish[];
  /** Which of the requested tags this option satisfies */
  matched_tags: string[];
  /** null when stock checking was not requested */
  availability: { can_cook: boolean; short_ingredients: ShortIngredient[] } | null;
  /** Everything the option needs for one meal: per member and in total. Combos are merged. */
  ingredients: ScaledIngredient[];
}

export interface MenuSuggestions {
  meal_slot: MealSlot;
  check_stock: boolean;
  total_servings: number;
  members: ScaledIngredients['members'];
  singles: MenuOption[];
  combos: MenuOption[];
}

interface DishRow {
  id: number;
  name: string;
  meal_slots: string;
  diet_type: DietType;
  tags: string;
}

interface Candidate {
  dish: MenuDish;
  matchedTags: string[];
  scaled: ScaledIngredients;
}

function tidy(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/** Adds up the ingredient needs of several dishes cooked for the same meal. */
function mergeIngredients(lists: ScaledIngredient[][]): ScaledIngredient[] {
  const merged = new Map<number, ScaledIngredient>();
  for (const line of lists.flat()) {
    const existing = merged.get(line.ingredient_id);
    if (!existing) {
      merged.set(line.ingredient_id, { ...line, member_quantities: [...line.member_quantities] });
      continue;
    }
    existing.quantity_per_serving = tidy(existing.quantity_per_serving + line.quantity_per_serving);
    existing.required_quantity = tidy(existing.required_quantity + line.required_quantity);
    existing.member_quantities = existing.member_quantities.map((quantity, index) => tidy(quantity + line.member_quantities[index]));
    // A combined line no longer has a single factor
    if (existing.age_scaling_factor !== line.age_scaling_factor) existing.age_scaling_factor = null;
    existing.in_stock = existing.available_quantity >= existing.required_quantity;
  }
  return [...merged.values()];
}

function shortIngredients(ingredients: ScaledIngredient[]): ShortIngredient[] {
  return ingredients
    .filter((line) => !line.in_stock)
    .map((line) => ({
      ingredient_id: line.ingredient_id,
      name: line.name,
      unit: line.unit,
      required_quantity: line.required_quantity,
      available_quantity: line.available_quantity,
      shortfall: tidy(line.required_quantity - line.available_quantity),
    }));
}

export function createMenuGenerator(db: Db) {
  const portions = createPortionCalculator(db);

  return {
    /**
     * Candidate menus for one part of the day.
     *
     * Query: dishes served in `mealSlot`, of `dietType` if given, carrying the
     * requested tags (all of them, or at least one).
     *
     * Ranking, in order:
     *   1. more of the requested tags matched
     *   2. with stock checking: cookable from the pantry first, then fewest short ingredients
     *   3. singles: full dishes before sides (except for snacks, where a side is a fine snack)
     *      combos: pairs sharing fewer ingredients, for variety
     *   4. name, so results are stable
     *
     * Combos pair a main dish with a side. Both must pass the filters, and with
     * stock checking their needs are added together before comparing to stock.
     */
    generate(request: MenuRequest): MenuSuggestions {
      const wanted = [...new Set(request.tags ?? [])];
      const checkStock = request.checkStock ?? false;

      const rows = all<DishRow>(
        db,
        `SELECT d.id, d.name, d.meal_slots, d.diet_type, d.tags
           FROM dishes d
          WHERE EXISTS (SELECT 1 FROM json_each(d.meal_slots) WHERE value = ?)
            ${request.dietType ? 'AND d.diet_type = ?' : ''}
          ORDER BY d.name`,
        ...(request.dietType ? [request.mealSlot, request.dietType] : [request.mealSlot]),
      );

      const candidates: Candidate[] = [];
      for (const row of rows) {
        const tags = JSON.parse(row.tags) as string[];
        const matchedTags = wanted.filter((tag) => tags.includes(tag));
        const passes = wanted.length === 0 || (request.matchAllTags ? matchedTags.length === wanted.length : matchedTags.length > 0);
        if (!passes) continue;

        const scaled = portions.calculateScaledIngredients(row.id, request.members);
        if (!scaled) continue;
        candidates.push({
          dish: {
            id: row.id,
            name: row.name,
            meal_slots: JSON.parse(row.meal_slots) as MealSlot[],
            diet_type: row.diet_type,
            tags,
            is_side: tags.includes(SIDE_TAG) || scaled.ingredients.length <= SIDE_MAX_INGREDIENTS,
          },
          matchedTags,
          scaled,
        });
      }

      const toOption = (parts: Candidate[]): MenuOption => {
        const ingredients = mergeIngredients(parts.map((part) => part.scaled.ingredients));
        const short = shortIngredients(ingredients);
        return {
          key: parts.map((part) => part.dish.id).join('-'),
          kind: parts.length === 1 ? 'SINGLE' : 'COMBO',
          dishes: parts.map((part) => part.dish),
          matched_tags: wanted.filter((tag) => parts.some((part) => part.matchedTags.includes(tag))),
          availability: checkStock ? { can_cook: short.length === 0, short_ingredients: short } : null,
          ingredients,
        };
      };

      /** Ranking steps 1 and 2, shared by singles and combos. Negative: `a` first. */
      const compareCommon = (a: MenuOption, b: MenuOption): number =>
        b.matched_tags.length - a.matched_tags.length ||
        (a.availability?.short_ingredients.length ?? 0) - (b.availability?.short_ingredients.length ?? 0);

      const name = (option: MenuOption) => option.dishes.map((dish) => dish.name).join(' + ');
      const sidesLast = request.mealSlot !== 'MID_DAY_SNACK';

      const singles = candidates
        .map((candidate) => toOption([candidate]))
        .sort(
          (a, b) =>
            compareCommon(a, b) ||
            (sidesLast ? Number(a.dishes[0].is_side) - Number(b.dishes[0].is_side) : 0) ||
            name(a).localeCompare(name(b)),
        );

      // Combos: each of the best mains with the side that suits it best
      const byId = new Map(candidates.map((candidate) => [candidate.dish.id, candidate]));
      const sides = candidates.filter((candidate) => candidate.dish.is_side);
      const mains = singles
        .filter((option) => !option.dishes[0].is_side)
        .slice(0, MAINS_TO_PAIR)
        .map((option) => byId.get(option.dishes[0].id)!);

      const sharedCount = (a: Candidate, b: Candidate) => {
        const ids = new Set(a.scaled.ingredients.map((line) => line.ingredient_id));
        return b.scaled.ingredients.filter((line) => ids.has(line.ingredient_id)).length;
      };
      const timesUsed = new Map<number, number>();
      const combos: Array<{ option: MenuOption; shared: number }> = [];

      for (const main of mains) {
        const best = sides
          .map((side) => ({ side, option: toOption([main, side]), shared: sharedCount(main, side) }))
          .sort(
            (a, b) =>
              compareCommon(a.option, b.option) ||
              a.shared - b.shared ||
              // Spread the sides around instead of suggesting chai with everything
              (timesUsed.get(a.side.dish.id) ?? 0) - (timesUsed.get(b.side.dish.id) ?? 0) ||
              a.side.dish.name.localeCompare(b.side.dish.name),
          )[0];
        if (!best) break;
        timesUsed.set(best.side.dish.id, (timesUsed.get(best.side.dish.id) ?? 0) + 1);
        combos.push({ option: best.option, shared: best.shared });
      }
      combos.sort((a, b) => compareCommon(a.option, b.option) || a.shared - b.shared || name(a.option).localeCompare(name(b.option)));

      const members = request.members.map((member) => ({
        id: member.id ?? null,
        name: member.name ?? null,
        age: member.age,
        age_group: ageGroupFor(member.age).key,
        portion_multiplier: effectivePortionMultiplier(member.age, member.portion_multiplier),
      }));
      return {
        meal_slot: request.mealSlot,
        check_stock: checkStock,
        total_servings: tidy(members.reduce((sum, member) => sum + member.portion_multiplier, 0)),
        members,
        singles,
        combos: combos.slice(0, MAX_COMBOS).map((combo) => combo.option),
      };
    },
  };
}
