import { DEFAULT_REORDER_THRESHOLD_RATIO } from '../domain/constants.ts';
import { syncReplenishment } from '../domain/replenishment.ts';
import { type Db, get, run, transaction } from './connection.ts';
import { DISHES, FAMILY_MEMBERS, INGREDIENTS } from './seed-data.ts';

const TABLES = ['replenishment_list', 'dish_ingredients', 'family_members', 'dishes', 'ingredients'];

export function isEmpty(db: Db): boolean {
  return get<{ count: number }>(db, 'SELECT COUNT(*) AS count FROM dishes')?.count === 0;
}

/** Wipes all data and loads the seed set. */
export function seedDatabase(db: Db): { dishes: number; ingredients: number; familyMembers: number; replenishment: number } {
  return transaction(db, () => {
    for (const table of TABLES) {
      run(db, `DELETE FROM ${table}`);
    }
    run(db, `DELETE FROM sqlite_sequence WHERE name IN (${TABLES.map(() => '?').join(', ')})`, ...TABLES);

    const ingredientIds = new Map<string, number>();
    for (const item of INGREDIENTS) {
      const result = run(
        db,
        `INSERT INTO ingredients (name, unit, initial_quantity, available_quantity, reorder_threshold_ratio)
         VALUES (?, ?, ?, ?, ?)`,
        item.name,
        item.unit,
        item.initial,
        item.available,
        item.reorderThresholdRatio ?? DEFAULT_REORDER_THRESHOLD_RATIO,
      );
      ingredientIds.set(item.name, Number(result.lastInsertRowid));
    }

    for (const dish of DISHES) {
      const result = run(
        db,
        `INSERT INTO dishes (name, meal_slots, diet_type, tags, base_servings)
         VALUES (?, ?, ?, ?, ?)`,
        dish.name,
        JSON.stringify(dish.mealSlots),
        dish.dietType,
        JSON.stringify(dish.tags),
        dish.baseServings,
      );
      const dishId = Number(result.lastInsertRowid);

      for (const [ingredientName, quantity, ageScalingFactor] of dish.ingredients) {
        const ingredientId = ingredientIds.get(ingredientName);
        if (ingredientId === undefined) {
          throw new Error(`Seed error: "${dish.name}" uses unknown ingredient "${ingredientName}"`);
        }
        run(
          db,
          `INSERT INTO dish_ingredients (dish_id, ingredient_id, quantity_per_serving, age_scaling_factor)
           VALUES (?, ?, ?, ?)`,
          dishId,
          ingredientId,
          quantity,
          ageScalingFactor ?? null,
        );
      }
    }

    for (const member of FAMILY_MEMBERS) {
      run(
        db,
        'INSERT INTO family_members (name, age, portion_multiplier) VALUES (?, ?, ?)',
        member.name,
        member.age,
        member.portionMultiplier ?? null,
      );
    }

    // Flag whatever is already below its reorder threshold.
    for (const ingredientId of ingredientIds.values()) {
      syncReplenishment(db, ingredientId);
    }

    return {
      dishes: DISHES.length,
      ingredients: INGREDIENTS.length,
      familyMembers: FAMILY_MEMBERS.length,
      replenishment: get<{ count: number }>(db, 'SELECT COUNT(*) AS count FROM replenishment_list')?.count ?? 0,
    };
  });
}
