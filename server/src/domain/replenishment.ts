import { type Db, get, run } from '../db/connection.ts';

interface StockLevel {
  initial_quantity: number;
  available_quantity: number;
  reorder_threshold_ratio: number;
}

/** Guards the threshold comparison against floating-point noise (0.8499999999 vs 0.85). */
const EPSILON = 1e-9;

/** consumed_ratio = (initial_quantity - available_quantity) / initial_quantity, kept within 0..1. */
export function consumedRatio(stock: Pick<StockLevel, 'initial_quantity' | 'available_quantity'>): number {
  const ratio = (stock.initial_quantity - stock.available_quantity) / stock.initial_quantity;
  return Math.min(1, Math.max(0, ratio));
}

export function percentConsumed(stock: Pick<StockLevel, 'initial_quantity' | 'available_quantity'>): number {
  return Math.round(consumedRatio(stock) * 1000) / 10;
}

/**
 * True once the ingredient is depleted enough to replenish: consumed_ratio has
 * reached 1 - reorder_threshold_ratio. With the default threshold of 0.15 that
 * is consumed_ratio >= 0.85.
 */
export function needsReorder(stock: StockLevel): boolean {
  return consumedRatio(stock) >= 1 - stock.reorder_threshold_ratio - EPSILON;
}

export type StockStatus = 'IN_STOCK' | 'LOW' | 'REORDER' | 'OUT_OF_STOCK';

/**
 * Status shown in the pantry:
 * - OUT_OF_STOCK: nothing left
 * - REORDER: at or below the reorder threshold (on the replenishment list)
 * - LOW: within twice the threshold, so a reorder is coming up
 * - IN_STOCK: everything else
 */
export function stockStatus(stock: StockLevel): StockStatus {
  if (stock.available_quantity === 0) return 'OUT_OF_STOCK';
  if (needsReorder(stock)) return 'REORDER';
  const remaining = stock.available_quantity / stock.initial_quantity;
  return remaining <= stock.reorder_threshold_ratio * 2 ? 'LOW' : 'IN_STOCK';
}

/**
 * Keeps the replenishment list in step with an ingredient's stock level.
 * Call after every change to an ingredient's quantities.
 *
 * - At or below the threshold: add an entry (or refresh the percentage of the
 *   existing one, keeping its status and trigger time).
 * - Above the threshold: remove the entry, since it has been restocked.
 */
export function syncReplenishment(db: Db, ingredientId: number): void {
  const stock = get<StockLevel>(
    db,
    `SELECT initial_quantity, available_quantity, reorder_threshold_ratio
       FROM ingredients WHERE id = ?`,
    ingredientId,
  );
  if (!stock) return;

  if (needsReorder(stock)) {
    run(
      db,
      `INSERT INTO replenishment_list (ingredient_id, percent_consumed)
       VALUES (?, ?)
       ON CONFLICT (ingredient_id) DO UPDATE SET percent_consumed = excluded.percent_consumed`,
      ingredientId,
      percentConsumed(stock),
    );
  } else {
    run(db, 'DELETE FROM replenishment_list WHERE ingredient_id = ?', ingredientId);
  }
}
