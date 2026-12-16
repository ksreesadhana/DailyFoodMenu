import { Router } from 'express';
import { type Db, all, get, run, transaction } from '../db/connection.ts';
import { DEFAULT_REORDER_THRESHOLD_RATIO, MAX_QUANTITY, UNITS, isOneOf } from '../domain/constants.ts';
import { needsReorder, percentConsumed, stockStatus, syncReplenishment } from '../domain/replenishment.ts';
import { HttpError, parseId } from '../http.ts';

interface IngredientRow {
  id: number;
  name: string;
  unit: string;
  initial_quantity: number;
  available_quantity: number;
  reorder_threshold_ratio: number;
}

const MAX_NAME_LENGTH = 60;

function toIngredient(row: IngredientRow) {
  const consumed = percentConsumed(row);
  return {
    ...row,
    percent_consumed: consumed,
    percent_remaining: Math.round((100 - consumed) * 10) / 10,
    needs_reorder: needsReorder(row),
    stock_status: stockStatus(row),
  };
}

function parseQuantity(value: unknown, field: string, { allowZero }: { allowZero: boolean }): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || (!allowZero && value === 0)) {
    throw new HttpError(400, `${field} must be a ${allowZero ? 'non-negative' : 'positive'} number`);
  }
  if (value > MAX_QUANTITY) {
    throw new HttpError(400, `${field} cannot be more than ${MAX_QUANTITY.toLocaleString('en')}`);
  }
  return value;
}

export function ingredientsRouter(db: Db): Router {
  const router = Router();

  const findOrThrow = (id: number): IngredientRow => {
    const row = get<IngredientRow>(db, 'SELECT * FROM ingredients WHERE id = ?', id);
    if (!row) throw new HttpError(404, 'Ingredient not found');
    return row;
  };

  router.get('/', (_req, res) => {
    res.json(all<IngredientRow>(db, 'SELECT * FROM ingredients ORDER BY name').map(toIngredient));
  });

  // POST /api/ingredients { name, unit, initial_quantity, reorder_threshold_ratio? }
  // A new ingredient starts full: available_quantity = initial_quantity.
  router.post('/', (req, res) => {
    const body = (typeof req.body === 'object' && req.body !== null ? req.body : {}) as Record<string, unknown>;

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > MAX_NAME_LENGTH) {
      throw new HttpError(400, `name is required (at most ${MAX_NAME_LENGTH} characters)`);
    }
    if (!isOneOf(UNITS, body.unit)) {
      throw new HttpError(400, `unit must be one of ${UNITS.join(', ')}`);
    }
    const initial = parseQuantity(body.initial_quantity, 'initial_quantity', { allowZero: false });
    const threshold = body.reorder_threshold_ratio ?? DEFAULT_REORDER_THRESHOLD_RATIO;
    if (typeof threshold !== 'number' || !(threshold > 0 && threshold < 1)) {
      throw new HttpError(400, 'reorder_threshold_ratio must be a number between 0 and 1');
    }

    if (get(db, 'SELECT id FROM ingredients WHERE name = ?', name)) {
      throw new HttpError(409, `An ingredient named "${name}" already exists`);
    }
    const result = run(
      db,
      `INSERT INTO ingredients (name, unit, initial_quantity, available_quantity, reorder_threshold_ratio)
       VALUES (?, ?, ?, ?, ?)`,
      name,
      body.unit,
      initial,
      initial,
      threshold,
    );
    res.status(201).json(toIngredient(findOrThrow(Number(result.lastInsertRowid))));
  });

  // PATCH /api/ingredients/:id { available_quantity }: correct the stock on hand
  router.patch('/:id', (req, res) => {
    const id = parseId(req.params.id);
    const available = parseQuantity(req.body?.available_quantity, 'available_quantity', { allowZero: true });
    const current = findOrThrow(id);
    if (available > current.initial_quantity) {
      throw new HttpError(400, 'available_quantity cannot exceed initial_quantity; use restock to add stock');
    }

    transaction(db, () => {
      run(db, 'UPDATE ingredients SET available_quantity = ? WHERE id = ?', available, id);
      syncReplenishment(db, id);
    });
    res.json(toIngredient(findOrThrow(id)));
  });

  // POST /api/ingredients/:id/restock { add_quantity? }
  // Restocking starts a new consumption cycle: afterwards initial_quantity equals
  // available_quantity, so the ingredient reads as 0% consumed.
  // - With add_quantity: top up, adding to whatever is left.
  // - Without: refill back up to the previous initial quantity.
  router.post('/:id/restock', (req, res) => {
    const id = parseId(req.params.id);
    const current = findOrThrow(id);
    const added = req.body?.add_quantity;
    const quantity =
      added === undefined || added === null
        ? current.initial_quantity
        : current.available_quantity + parseQuantity(added, 'add_quantity', { allowZero: false });

    if (quantity > MAX_QUANTITY) {
      throw new HttpError(400, `Stock cannot be more than ${MAX_QUANTITY.toLocaleString('en')} ${current.unit}`);
    }

    transaction(db, () => {
      run(db, 'UPDATE ingredients SET initial_quantity = ?, available_quantity = ? WHERE id = ?', quantity, quantity, id);
      syncReplenishment(db, id);
    });
    res.json(toIngredient(findOrThrow(id)));
  });

  // DELETE /api/ingredients/:id: refused while any dish's recipe uses the ingredient
  router.delete('/:id', (req, res) => {
    const id = parseId(req.params.id);
    findOrThrow(id);
    const usedIn = all<{ name: string }>(
      db,
      `SELECT d.name FROM dish_ingredients di JOIN dishes d ON d.id = di.dish_id
        WHERE di.ingredient_id = ? ORDER BY d.name`,
      id,
    );
    if (usedIn.length > 0) {
      const names = usedIn.slice(0, 3).map((dish) => dish.name).join(', ');
      const more = usedIn.length > 3 ? ` and ${usedIn.length - 3} more` : '';
      throw new HttpError(409, `Cannot delete: used in ${names}${more}. Remove it from those recipes first.`);
    }
    run(db, 'DELETE FROM ingredients WHERE id = ?', id);
    res.status(204).end();
  });

  return router;
}
