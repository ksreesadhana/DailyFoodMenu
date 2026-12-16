import { type Db, all, get, run, transaction } from '../db/connection.ts';
import { consumedRatio, needsReorder, percentConsumed, syncReplenishment } from '../domain/replenishment.ts';
import { type HouseholdMember, createPortionCalculator } from './portion-calculator.ts';

export interface AcceptMenuRequest {
  /** The dishes being cooked for this meal: one, or several for a combo. */
  dishIds: number[];
  /** Who is eating. */
  members: HouseholdMember[];
  /**
   * false (default): refuse when any ingredient is short, changing nothing.
   * true: cook anyway, using up whatever is left of the short ingredients.
   */
  allowShortfall?: boolean;
}

export interface ShortIngredient {
  ingredient_id: number;
  name: string;
  unit: string;
  required_quantity: number;
  available_quantity: number;
  shortfall: number;
}

export interface Deduction {
  ingredient_id: number;
  name: string;
  unit: string;
  /** What the meal called for */
  required_quantity: number;
  /** What was actually taken from stock (less than required only when short) */
  deducted_quantity: number;
  available_before: number;
  available_after: number;
  initial_quantity: number;
  /** (initial - available) / initial, after the deduction */
  consumed_ratio: number;
  percent_consumed: number;
  /** On the replenishment list after this meal */
  needs_replenishment: boolean;
  /** Crossed its threshold because of this meal */
  newly_flagged: boolean;
}

export type AcceptMenuResult =
  | { status: 'DISH_NOT_FOUND'; dish_id: number }
  | { status: 'INSUFFICIENT_STOCK'; short_ingredients: ShortIngredient[] }
  | {
      status: 'ACCEPTED';
      dishes: { id: number; name: string }[];
      total_servings: number;
      deductions: Deduction[];
      /** Ingredients that could not be fully supplied (only with allowShortfall) */
      short_ingredients: ShortIngredient[];
      /** Ingredients this meal pushed onto the replenishment list */
      newly_flagged: Deduction[];
    };

interface StockRow {
  id: number;
  initial_quantity: number;
  available_quantity: number;
  reorder_threshold_ratio: number;
}

function tidy(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export function createMenuAcceptance(db: Db) {
  const portions = createPortionCalculator(db);

  return {
    /**
     * Accepts a menu: works out the age-scaled quantity of every ingredient for
     * the people eating, deducts it from the pantry, and puts any ingredient
     * that has reached its depletion threshold (85% consumed by default) on the
     * replenishment list.
     *
     * Everything happens in one transaction. Stock never goes below zero: when
     * an ingredient is short the menu is refused untouched, unless
     * `allowShortfall` is set, in which case the ingredient is used up.
     */
    accept(request: AcceptMenuRequest): AcceptMenuResult {
      const dishIds = [...new Set(request.dishIds)];

      return transaction(db, (): AcceptMenuResult => {
        // 1. Total requirement per ingredient across all dishes, read inside the
        //    transaction so the stock check and the deduction see the same data
        const dishes: { id: number; name: string }[] = [];
        const required = new Map<number, { name: string; unit: string; quantity: number }>();
        let totalServings = 0;

        for (const dishId of dishIds) {
          const scaled = portions.calculateScaledIngredients(dishId, request.members);
          if (!scaled) return { status: 'DISH_NOT_FOUND', dish_id: dishId };
          dishes.push({ id: scaled.dish_id, name: scaled.dish_name });
          totalServings = scaled.total_servings;
          for (const line of scaled.ingredients) {
            const entry = required.get(line.ingredient_id) ?? { name: line.name, unit: line.unit, quantity: 0 };
            entry.quantity = tidy(entry.quantity + line.required_quantity);
            required.set(line.ingredient_id, entry);
          }
        }

        // 2. Compare against current stock
        const ids = [...required.keys()];
        const stock = new Map(
          all<StockRow>(
            db,
            `SELECT id, initial_quantity, available_quantity, reorder_threshold_ratio
               FROM ingredients WHERE id IN (${ids.map(() => '?').join(', ')})`,
            ...ids,
          ).map((row) => [row.id, row]),
        );

        const short: ShortIngredient[] = [];
        for (const [id, need] of required) {
          const available = stock.get(id)!.available_quantity;
          if (need.quantity > available) {
            short.push({
              ingredient_id: id,
              name: need.name,
              unit: need.unit,
              required_quantity: need.quantity,
              available_quantity: available,
              shortfall: tidy(need.quantity - available),
            });
          }
        }
        if (short.length > 0 && !request.allowShortfall) {
          return { status: 'INSUFFICIENT_STOCK', short_ingredients: short };
        }

        // 3. Deduct, never below zero, then re-check each ingredient's depletion
        const deductions: Deduction[] = [];
        for (const [id, need] of required) {
          if (need.quantity === 0) continue;
          const before = stock.get(id)!;
          const wasFlagged = get(db, 'SELECT 1 FROM replenishment_list WHERE ingredient_id = ?', id) !== undefined;

          const availableAfter = Math.max(0, tidy(before.available_quantity - need.quantity));
          run(db, 'UPDATE ingredients SET available_quantity = ? WHERE id = ?', availableAfter, id);
          syncReplenishment(db, id);

          const after = { ...before, available_quantity: availableAfter };
          const flagged = needsReorder(after);
          deductions.push({
            ingredient_id: id,
            name: need.name,
            unit: need.unit,
            required_quantity: need.quantity,
            deducted_quantity: tidy(before.available_quantity - availableAfter),
            available_before: before.available_quantity,
            available_after: availableAfter,
            initial_quantity: before.initial_quantity,
            consumed_ratio: tidy(consumedRatio(after)),
            percent_consumed: percentConsumed(after),
            needs_replenishment: flagged,
            newly_flagged: flagged && !wasFlagged,
          });
        }

        return {
          status: 'ACCEPTED',
          dishes,
          total_servings: totalServings,
          deductions,
          short_ingredients: short,
          newly_flagged: deductions.filter((deduction) => deduction.newly_flagged),
        };
      });
    },
  };
}
