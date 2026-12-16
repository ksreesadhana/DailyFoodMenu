import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';
import type { Db } from './db/connection.ts';
import { COMMON_TAGS, DIET_TYPES, MEAL_SLOTS, REPLENISHMENT_STATUSES, UNITS } from './domain/constants.ts';
import { AGE_GROUPS } from './domain/portions.ts';
import { errorHandler, notFoundHandler } from './http.ts';
import { dishesRouter } from './routes/dishes.ts';
import { familyMembersRouter } from './routes/family-members.ts';
import { ingredientsRouter } from './routes/ingredients.ts';
import { menuRouter } from './routes/menu.ts';
import { replenishmentRouter } from './routes/replenishment.ts';

const CLIENT_DIST = path.resolve(import.meta.dirname, '../../client/dist');

export function createApp(db: Db): Express {
  const app = express();
  app.use(express.json());

  const api = express.Router();
  api.get('/meta', (_req, res) => {
    res.json({
      meal_slots: MEAL_SLOTS,
      diet_types: DIET_TYPES,
      units: UNITS,
      replenishment_statuses: REPLENISHMENT_STATUSES,
      common_tags: COMMON_TAGS,
      age_groups: AGE_GROUPS.map(({ key, label, minAge, maxAge, portionMultiplier }) => ({
        key,
        label,
        min_age: minAge,
        max_age: Number.isFinite(maxAge) ? maxAge : null,
        portion_multiplier: portionMultiplier,
      })),
    });
  });
  api.use('/dishes', dishesRouter(db));
  api.use('/ingredients', ingredientsRouter(db));
  api.use('/family-members', familyMembersRouter(db));
  api.use('/menu', menuRouter(db));
  api.use('/replenishment', replenishmentRouter(db));
  api.use(notFoundHandler);
  app.use('/api', api);

  // In production the server also serves the built client (npm run build).
  if (existsSync(CLIENT_DIST)) {
    app.use(express.static(CLIENT_DIST));
    app.get('/{*path}', (_req, res) => res.sendFile(path.join(CLIENT_DIST, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
