import { Router } from 'express';
import type { Db } from '../db/connection.ts';
import { DIET_TYPES, MEAL_SLOTS, isOneOf } from '../domain/constants.ts';
import { HttpError } from '../http.ts';
import { createMenuAcceptance } from '../services/menu-acceptance.ts';
import { createMenuGenerator } from '../services/menu-generator.ts';
import { normalizeTag } from './dishes.ts';
import { loadMembers } from './family-members.ts';

const MAX_DISHES_PER_MENU = 4;

function parseFlag(value: unknown, name: string): boolean {
  if (value === undefined || value === 'false') return false;
  if (value === 'true') return true;
  throw new HttpError(400, `${name} must be true or false`);
}

export function menuRouter(db: Db): Router {
  const router = Router();
  const generator = createMenuGenerator(db);
  const acceptance = createMenuAcceptance(db);

  // GET /api/menu/suggestions
  //   ?meal_slot=DINNER            required
  //   &diet_type=HEALTH_CONSCIOUS  optional hard filter
  //   &tags=KETO,HIGH_PROTEIN      optional; match any by default
  //   &match_all_tags=true         require every tag
  //   &check_stock=true            compare against the pantry and rank cookable options first
  //   &member_ids=1,3              who is eating; default is the whole family
  router.get('/suggestions', (req, res) => {
    const { meal_slot, diet_type, tags, match_all_tags, check_stock, member_ids } = req.query;

    if (!isOneOf(MEAL_SLOTS, meal_slot)) {
      throw new HttpError(400, `meal_slot is required: one of ${MEAL_SLOTS.join(', ')}`);
    }
    if (diet_type !== undefined && !isOneOf(DIET_TYPES, diet_type)) {
      throw new HttpError(400, `diet_type must be one of ${DIET_TYPES.join(', ')}`);
    }
    if (tags !== undefined && typeof tags !== 'string') {
      throw new HttpError(400, 'tags must be a comma-separated list');
    }

    res.json(
      generator.generate({
        mealSlot: meal_slot,
        dietType: diet_type,
        tags: tags ? tags.split(',').filter(Boolean).map(normalizeTag) : [],
        matchAllTags: parseFlag(match_all_tags, 'match_all_tags'),
        checkStock: parseFlag(check_stock, 'check_stock'),
        members: loadMembers(db, member_ids),
      }),
    );
  });

  // POST /api/menu/accept { dish_ids: [3, 12], member_ids?: [1, 2], allow_shortfall?: false }
  // Cooks the menu: deducts the family's scaled ingredient needs from the pantry
  // and flags anything that reached its depletion threshold.
  //   200  accepted: deductions and newly flagged ingredients
  //   409  an ingredient is short and allow_shortfall was not set; nothing changed
  router.post('/accept', (req, res) => {
    const body = (typeof req.body === 'object' && req.body !== null ? req.body : {}) as Record<string, unknown>;

    const dishIds = body.dish_ids;
    if (!Array.isArray(dishIds) || dishIds.length === 0 || dishIds.length > MAX_DISHES_PER_MENU) {
      throw new HttpError(400, `dish_ids must list 1 to ${MAX_DISHES_PER_MENU} dishes`);
    }
    if (!dishIds.every((id) => Number.isInteger(id) && id > 0)) {
      throw new HttpError(400, 'dish_ids must be positive whole numbers');
    }
    const memberIds = body.member_ids;
    if (memberIds !== undefined && !(Array.isArray(memberIds) && memberIds.every((id) => Number.isInteger(id)))) {
      throw new HttpError(400, 'member_ids must be a list of family member ids');
    }
    if (body.allow_shortfall !== undefined && typeof body.allow_shortfall !== 'boolean') {
      throw new HttpError(400, 'allow_shortfall must be true or false');
    }

    const members = loadMembers(db, memberIds === undefined ? undefined : (memberIds as number[]).join(','));
    if (members.length === 0) {
      throw new HttpError(400, 'No family members to cook for. Add members in the Family tab first.');
    }

    const result = acceptance.accept({ dishIds: dishIds as number[], members, allowShortfall: body.allow_shortfall === true });
    if (result.status === 'DISH_NOT_FOUND') throw new HttpError(404, `Dish ${result.dish_id} not found`);
    if (result.status === 'INSUFFICIENT_STOCK') {
      res.status(409).json({
        error: 'Not enough stock for this menu. Nothing was deducted.',
        ...result,
      });
      return;
    }
    res.json(result);
  });

  return router;
}
