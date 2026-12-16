import { type Db, all, get } from '../db/connection.ts';
import {
  type AgeGroupKey,
  type PortionMember,
  ageGroupFor,
  effectivePortionMultiplier,
  quantityForFamily,
  quantityForMember,
} from '../domain/portions.ts';

/** A person eating the meal. Only `age` is required; `id` and `name` are passed through. */
export interface HouseholdMember extends PortionMember {
  id?: number;
  name?: string;
}

export interface ScaledIngredient {
  ingredient_id: number;
  name: string;
  unit: string;
  quantity_per_serving: number;
  age_scaling_factor: number | null;
  /** Each person's share, in the same order as `members` */
  member_quantities: number[];
  /** Total needed for everyone, for one meal */
  required_quantity: number;
  available_quantity: number;
  in_stock: boolean;
}

export interface ScaledIngredients {
  dish_id: number;
  dish_name: string;
  /** Sum of everyone's portion multipliers: the meal in adult servings */
  total_servings: number;
  members: Array<{
    id: number | null;
    name: string | null;
    age: number;
    age_group: AgeGroupKey;
    portion_multiplier: number;
  }>;
  ingredients: ScaledIngredient[];
}

interface RecipeRow {
  ingredient_id: number;
  name: string;
  unit: string;
  quantity_per_serving: number;
  age_scaling_factor: number | null;
  available_quantity: number;
}

/** Removes floating-point noise (0.30000000000000004) without losing real precision. */
function tidy(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export function createPortionCalculator(db: Db) {
  return {
    /**
     * The quantity of each ingredient needed to cook `dishId` once for the given
     * people. Each person's share of an ingredient is:
     *
     *   quantity_per_serving x portion multiplier x age_scaling_factor
     *
     * where the portion multiplier is their manual override or their age-group
     * rule, and age_scaling_factor (when the recipe line has one) applies only
     * to children and seniors.
     *
     * Returns null when the dish does not exist.
     */
    calculateScaledIngredients(dishId: number, familyMembers: HouseholdMember[]): ScaledIngredients | null {
      const dish = get<{ id: number; name: string }>(db, 'SELECT id, name FROM dishes WHERE id = ?', dishId);
      if (!dish) return null;

      const recipe = all<RecipeRow>(
        db,
        `SELECT di.ingredient_id, i.name, i.unit, di.quantity_per_serving,
                di.age_scaling_factor, i.available_quantity
           FROM dish_ingredients di
           JOIN ingredients i ON i.id = di.ingredient_id
          WHERE di.dish_id = ?
          ORDER BY di.rowid`,
        dishId,
      );

      const members = familyMembers.map((member) => ({
        id: member.id ?? null,
        name: member.name ?? null,
        age: member.age,
        age_group: ageGroupFor(member.age).key,
        portion_multiplier: effectivePortionMultiplier(member.age, member.portion_multiplier),
      }));

      return {
        dish_id: dish.id,
        dish_name: dish.name,
        total_servings: tidy(members.reduce((sum, member) => sum + member.portion_multiplier, 0)),
        members,
        ingredients: recipe.map((line) => {
          const required = tidy(quantityForFamily(line, familyMembers));
          return {
            ...line,
            member_quantities: familyMembers.map((member) => tidy(quantityForMember(line, member))),
            required_quantity: required,
            in_stock: line.available_quantity >= required,
          };
        }),
      };
    },
  };
}

export type PortionCalculator = ReturnType<typeof createPortionCalculator>;
