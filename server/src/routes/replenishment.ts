import { Router } from 'express';
import { type Db, all, get, run } from '../db/connection.ts';
import { REPLENISHMENT_STATUSES, isOneOf } from '../domain/constants.ts';
import { HttpError, parseId } from '../http.ts';

const SELECT_ENTRIES = `
  SELECT r.id, r.ingredient_id, r.triggered_at, r.percent_consumed, r.status,
         i.name AS ingredient_name, i.unit, i.initial_quantity, i.available_quantity,
         i.initial_quantity - i.available_quantity AS consumed_quantity,
         ROUND(100 - r.percent_consumed, 1) AS percent_remaining,
         i.reorder_threshold_ratio
    FROM replenishment_list r
    JOIN ingredients i ON i.id = r.ingredient_id`;

export function replenishmentRouter(db: Db): Router {
  const router = Router();

  // GET /api/replenishment?status=PENDING
  router.get('/', (req, res) => {
    const { status } = req.query;
    if (status === undefined) {
      res.json(all(db, `${SELECT_ENTRIES} ORDER BY r.status DESC, r.percent_consumed DESC`));
      return;
    }
    if (!isOneOf(REPLENISHMENT_STATUSES, status)) {
      throw new HttpError(400, `status must be one of ${REPLENISHMENT_STATUSES.join(', ')}`);
    }
    res.json(all(db, `${SELECT_ENTRIES} WHERE r.status = ? ORDER BY r.percent_consumed DESC`, status));
  });

  // PATCH /api/replenishment/:id { status }
  router.patch('/:id', (req, res) => {
    const id = parseId(req.params.id);
    const status: unknown = req.body?.status;
    if (!isOneOf(REPLENISHMENT_STATUSES, status)) {
      throw new HttpError(400, `status must be one of ${REPLENISHMENT_STATUSES.join(', ')}`);
    }
    const result = run(db, 'UPDATE replenishment_list SET status = ? WHERE id = ?', status, id);
    if (result.changes === 0) throw new HttpError(404, 'Replenishment entry not found');
    res.json(get(db, `${SELECT_ENTRIES} WHERE r.id = ?`, id));
  });

  return router;
}
