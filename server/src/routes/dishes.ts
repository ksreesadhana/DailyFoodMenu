import { Router } from 'express';
import { type Db, all, get, run, transaction } from '../db/connection.ts';
import {
  DIET_TYPES,
  type DietType,
  MAX_AGE_SCALING_FACTOR,
  MAX_BASE_SERVINGS,
  MAX_QUANTITY,
  MEAL_SLOTS,
  type MealSlot,
  isOneOf,
} from '../domain/constants.ts';
import { HttpError, parseId } from '../http.ts';
import { createPortionCalculator } from '../services/portion-calculator.ts';
import { loadMembers } from './family-members.ts';

interface DishRow {
  id: number;
  name: string;
  meal_slots: string;
  diet_type: DietType;
  tags: string;
  base_servings: number;
}

interface RecipeRow {
  dish_id: number;
  ingredient_id: number;
  name: string;
  unit: string;
  quantity_per_serving: number;
  age_scaling_factor: number | null;
  available_quantity: number;
}

interface RecipeLineInput {
  ingredient_id: number;
  quantity_per_serving: number;
  age_scaling_factor: number | null;
}

interface DishInput {
  name: string;
  meal_slots: MealSlot[];
  diet_type: DietType;
  tags: string[];
  base_servings: number;
  ingredients: RecipeLineInput[];
}

const MAX_NAME_LENGTH = 100;
const MAX_TAG_LENGTH = 40;

/** "Kid friendly" -> "KID_FRIENDLY", so tags compare equal however they were typed. */
export function normalizeTag(raw: unknown): string {
  if (typeof raw !== 'string') throw new HttpError(400, 'tags must be an array of strings');
  const tag = raw
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[^A-Z0-9_]/g, '');
  if (!tag || tag.length > MAX_TAG_LENGTH) {
    throw new HttpError(400, `Each tag needs letters or digits and at most ${MAX_TAG_LENGTH} characters`);
  }
  return tag;
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function parseDishInput(body: unknown): DishInput {
  if (typeof body !== 'object' || body === null) throw new HttpError(400, 'Request body must be a JSON object');
  const input = body as Record<string, unknown>;

  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > MAX_NAME_LENGTH) {
    throw new HttpError(400, `name is required (at most ${MAX_NAME_LENGTH} characters)`);
  }

  if (!Array.isArray(input.meal_slots) || input.meal_slots.length === 0) {
    throw new HttpError(400, 'Select at least one meal slot');
  }
  if (!input.meal_slots.every((slot) => isOneOf(MEAL_SLOTS, slot))) {
    throw new HttpError(400, `meal_slots must be from ${MEAL_SLOTS.join(', ')}`);
  }
  // Store slots in the canonical order regardless of how they were sent
  const mealSlots = MEAL_SLOTS.filter((slot) => (input.meal_slots as unknown[]).includes(slot));

  if (!isOneOf(DIET_TYPES, input.diet_type)) {
    throw new HttpError(400, `diet_type must be one of ${DIET_TYPES.join(', ')}`);
  }

  const rawTags = input.tags ?? [];
  if (!Array.isArray(rawTags)) throw new HttpError(400, 'tags must be an array of strings');
  const tags = [...new Set(rawTags.map(normalizeTag))];

  const baseServings = input.base_servings ?? 4;
  if (!Number.isInteger(baseServings) || (baseServings as number) <= 0 || (baseServings as number) > MAX_BASE_SERVINGS) {
    throw new HttpError(400, `base_servings must be a whole number from 1 to ${MAX_BASE_SERVINGS}`);
  }

  if (!Array.isArray(input.ingredients) || input.ingredients.length === 0) {
    throw new HttpError(400, 'Add at least one ingredient to the recipe');
  }
  const ingredients = input.ingredients.map((raw: unknown): RecipeLineInput => {
    const line = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    if (!Number.isInteger(line.ingredient_id)) {
      throw new HttpError(400, 'Each recipe line needs an ingredient_id');
    }
    if (!isPositiveNumber(line.quantity_per_serving) || line.quantity_per_serving > MAX_QUANTITY) {
      throw new HttpError(400, `quantity_per_serving must be a positive number, at most ${MAX_QUANTITY.toLocaleString('en')}`);
    }
    const factor = line.age_scaling_factor ?? null;
    if (factor !== null && (!isPositiveNumber(factor) || factor > MAX_AGE_SCALING_FACTOR)) {
      throw new HttpError(400, `age_scaling_factor must be greater than 0 and at most ${MAX_AGE_SCALING_FACTOR}, or omitted`);
    }
    return {
      ingredient_id: line.ingredient_id as number,
      quantity_per_serving: line.quantity_per_serving,
      age_scaling_factor: factor,
    };
  });
  if (new Set(ingredients.map((line) => line.ingredient_id)).size !== ingredients.length) {
    throw new HttpError(400, 'An ingredient can only appear once in a recipe');
  }

  return {
    name,
    meal_slots: mealSlots,
    diet_type: input.diet_type,
    tags,
    base_servings: baseServings as number,
    ingredients,
  };
}

function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export function dishesRouter(db: Db): Router {
  const router = Router();
  const portions = createPortionCalculator(db);

  /** Recipe lines for the given dishes (all dishes when omitted), in the order they were entered. */
  const recipeLines = (dishIds?: number[]): Map<number, RecipeRow[]> => {
    const filter = dishIds ? `WHERE di.dish_id IN (${dishIds.map(() => '?').join(', ')})` : '';
    const rows = all<RecipeRow>(
      db,
      `SELECT di.dish_id, di.ingredient_id, i.name, i.unit, di.quantity_per_serving,
              di.age_scaling_factor, i.available_quantity
         FROM dish_ingredients di
         JOIN ingredients i ON i.id = di.ingredient_id
         ${filter}
        ORDER BY di.rowid`,
      ...(dishIds ?? []),
    );
    const byDish = new Map<number, RecipeRow[]>();
    for (const row of rows) {
      const lines = byDish.get(row.dish_id) ?? [];
      lines.push(row);
      byDish.set(row.dish_id, lines);
    }
    return byDish;
  };

  const toDish = (row: DishRow, lines: RecipeRow[] = []) => ({
    ...row,
    meal_slots: JSON.parse(row.meal_slots) as MealSlot[],
    tags: JSON.parse(row.tags) as string[],
    ingredients: lines.map(({ ingredient_id, name, unit, quantity_per_serving, age_scaling_factor }) => ({
      ingredient_id,
      name,
      unit,
      quantity_per_serving,
      age_scaling_factor,
    })),
  });

  const findDish = (id: number) => {
    const row = get<DishRow>(db, 'SELECT * FROM dishes WHERE id = ?', id);
    if (!row) throw new HttpError(404, 'Dish not found');
    return toDish(row, recipeLines([id]).get(id));
  };

  /** Rejects names already taken by another dish and ingredient ids that do not exist. */
  const assertSavable = (input: DishInput, ownId?: number) => {
    const clash = get<{ id: number }>(db, 'SELECT id FROM dishes WHERE name = ? AND id IS NOT ?', input.name, ownId ?? null);
    if (clash) throw new HttpError(409, `A dish named "${input.name}" already exists`);

    const ids = input.ingredients.map((line) => line.ingredient_id);
    const found = all<{ id: number }>(db, `SELECT id FROM ingredients WHERE id IN (${ids.map(() => '?').join(', ')})`, ...ids);
    if (found.length !== ids.length) throw new HttpError(400, 'Recipe refers to an ingredient that is not in the pantry');
  };

  const insertRecipe = (dishId: number, lines: RecipeLineInput[]) => {
    for (const line of lines) {
      run(
        db,
        `INSERT INTO dish_ingredients (dish_id, ingredient_id, quantity_per_serving, age_scaling_factor)
         VALUES (?, ?, ?, ?)`,
        dishId,
        line.ingredient_id,
        line.quantity_per_serving,
        line.age_scaling_factor,
      );
    }
  };

  // GET /api/dishes?q=paneer&meal_slot=LUNCH&diet_type=HEALTH_CONSCIOUS&tag=KETO
  // `q` matches the dish name or any of its ingredient names.
  router.get('/', (req, res) => {
    const { q, meal_slot, diet_type, tag } = req.query;
    const where: string[] = [];
    const params: string[] = [];

    if (q !== undefined) {
      if (typeof q !== 'string') throw new HttpError(400, 'q must be a single value');
      const pattern = `%${escapeLike(q.trim())}%`;
      where.push(`(d.name LIKE ? ESCAPE '\\' OR EXISTS (
        SELECT 1 FROM dish_ingredients di JOIN ingredients i ON i.id = di.ingredient_id
         WHERE di.dish_id = d.id AND i.name LIKE ? ESCAPE '\\'))`);
      params.push(pattern, pattern);
    }
    if (meal_slot !== undefined) {
      if (!isOneOf(MEAL_SLOTS, meal_slot)) {
        throw new HttpError(400, `meal_slot must be one of ${MEAL_SLOTS.join(', ')}`);
      }
      where.push('EXISTS (SELECT 1 FROM json_each(d.meal_slots) WHERE value = ?)');
      params.push(meal_slot);
    }
    if (diet_type !== undefined) {
      if (!isOneOf(DIET_TYPES, diet_type)) {
        throw new HttpError(400, `diet_type must be one of ${DIET_TYPES.join(', ')}`);
      }
      where.push('d.diet_type = ?');
      params.push(diet_type);
    }
    if (tag !== undefined) {
      where.push('EXISTS (SELECT 1 FROM json_each(d.tags) WHERE value = ?)');
      params.push(normalizeTag(tag));
    }

    const rows = all<DishRow>(
      db,
      `SELECT d.* FROM dishes d
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY d.name`,
      ...params,
    );
    const lines = recipeLines();
    res.json(rows.map((row) => toDish(row, lines.get(row.id))));
  });

  // GET /api/dishes/:id
  router.get('/:id', (req, res) => {
    res.json(findDish(parseId(req.params.id)));
  });

  // GET /api/dishes/:id/scaled-ingredients?member_ids=1,3
  // What one meal of this dish needs for the household, or for just the listed
  // members when some people are not eating.
  router.get('/:id/scaled-ingredients', (req, res) => {
    const id = parseId(req.params.id);
    const result = portions.calculateScaledIngredients(id, loadMembers(db, req.query.member_ids));
    if (!result) throw new HttpError(404, 'Dish not found');
    res.json(result);
  });

  // POST /api/dishes: create a dish together with its recipe
  router.post('/', (req, res) => {
    const input = parseDishInput(req.body);
    const id = transaction(db, () => {
      assertSavable(input);
      const result = run(
        db,
        'INSERT INTO dishes (name, meal_slots, diet_type, tags, base_servings) VALUES (?, ?, ?, ?, ?)',
        input.name,
        JSON.stringify(input.meal_slots),
        input.diet_type,
        JSON.stringify(input.tags),
        input.base_servings,
      );
      const dishId = Number(result.lastInsertRowid);
      insertRecipe(dishId, input.ingredients);
      return dishId;
    });
    res.status(201).json(findDish(id));
  });

  // PUT /api/dishes/:id: replace a dish and its whole recipe
  router.put('/:id', (req, res) => {
    const id = parseId(req.params.id);
    const input = parseDishInput(req.body);
    transaction(db, () => {
      assertSavable(input, id);
      const result = run(
        db,
        'UPDATE dishes SET name = ?, meal_slots = ?, diet_type = ?, tags = ?, base_servings = ? WHERE id = ?',
        input.name,
        JSON.stringify(input.meal_slots),
        input.diet_type,
        JSON.stringify(input.tags),
        input.base_servings,
        id,
      );
      if (result.changes === 0) throw new HttpError(404, 'Dish not found');
      run(db, 'DELETE FROM dish_ingredients WHERE dish_id = ?', id);
      insertRecipe(id, input.ingredients);
    });
    res.json(findDish(id));
  });

  // DELETE /api/dishes/:id: the recipe lines go with it (ON DELETE CASCADE)
  router.delete('/:id', (req, res) => {
    const id = parseId(req.params.id);
    const result = run(db, 'DELETE FROM dishes WHERE id = ?', id);
    if (result.changes === 0) throw new HttpError(404, 'Dish not found');
    res.status(204).end();
  });

  return router;
}
