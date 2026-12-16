// End-to-end workflow, starting from an EMPTY database (no seed data):
//   stock the pantry -> create a tagged dish -> configure a multi-age family ->
//   verify scaling -> generate a menu -> accept it -> verify the database ->
//   cross 85% consumed -> replenishment list -> restock.
// The steps share one app and build on each other, so they run in order.
//
// Run just this file: node --test server/test/workflow.test.ts
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { patch, post, startTestApp } from './helpers.ts';

const app = await startTestApp({ seed: false });
const { api, db } = app;
after(() => app.close());

/** Reads stock straight from the database, bypassing the API. */
function stockInDatabase(): Record<string, number> {
  const rows = db.prepare('SELECT name, available_quantity FROM ingredients').all() as { name: string; available_quantity: number }[];
  return Object.fromEntries(rows.map((row) => [row.name, row.available_quantity]));
}

function replenishmentInDatabase() {
  return db
    .prepare(
      `SELECT i.name, r.status, r.percent_consumed
         FROM replenishment_list r JOIN ingredients i ON i.id = r.ingredient_id ORDER BY i.name`,
    )
    .all()
    // node:sqlite rows have no prototype; copy them so deepEqual can compare with plain objects
    .map((row) => ({ ...row })) as { name: string; status: string; percent_consumed: number }[];
}

const ingredientIds: Record<string, number> = {};
let dishId: number;

// One meal for the family below is 5.45 adult servings, so it needs:
//   Eggs 2 x 5.45 = 10.9 pcs, Paneer 100 x 5.45 = 545 g, Butter 5 x 5.45 = 27.25 g,
//   Onion 20 x (3.5 + 1.95 x 0.5) = 89.5 g (halved for the two children and the senior)
const MEAL = { Eggs: 10.9, Paneer: 545, Butter: 27.25, Onion: 89.5 };

test('step 1: the database starts empty', async () => {
  for (const path of ['/dishes', '/ingredients', '/family-members', '/replenishment']) {
    assert.deepEqual((await api(path)).body, [], path);
  }
});

test('step 2: stock the pantry; new ingredients start full', async () => {
  const pantry = [
    { name: 'Eggs', unit: 'pcs', initial_quantity: 30 },
    { name: 'Paneer', unit: 'g', initial_quantity: 1200 },
    { name: 'Butter', unit: 'g', initial_quantity: 500 },
    { name: 'Onion', unit: 'g', initial_quantity: 2000 },
  ];
  for (const item of pantry) {
    const created = await api('/ingredients', post(item));
    assert.equal(created.status, 201);
    assert.equal(created.body.available_quantity, item.initial_quantity);
    assert.equal(created.body.percent_consumed, 0);
    assert.equal(created.body.reorder_threshold_ratio, 0.15);
    ingredientIds[item.name] = created.body.id;
  }
  assert.deepEqual(stockInDatabase(), { Eggs: 30, Paneer: 1200, Butter: 500, Onion: 2000 });
});

test('step 3: create a dish with tags, meal slots and a recipe', async () => {
  const created = await api(
    '/dishes',
    post({
      name: 'Paneer Egg Scramble',
      meal_slots: ['BF', 'DINNER'],
      diet_type: 'HEALTH_CONSCIOUS',
      // Egg Recipe, Paneer Based, Keto, No Carbs, Protein Focused
      tags: ['EGG', 'PANEER', 'KETO', 'NO_CARBS', 'HIGH_PROTEIN'],
      base_servings: 4,
      ingredients: [
        { ingredient_id: ingredientIds.Eggs, quantity_per_serving: 2 },
        { ingredient_id: ingredientIds.Paneer, quantity_per_serving: 100 },
        { ingredient_id: ingredientIds.Butter, quantity_per_serving: 5 },
        { ingredient_id: ingredientIds.Onion, quantity_per_serving: 20, age_scaling_factor: 0.5 },
      ],
    }),
  );
  assert.equal(created.status, 201);
  dishId = created.body.id;

  // Stored as entered
  const stored = (await api(`/dishes/${dishId}`)).body;
  assert.deepEqual(stored.meal_slots, ['BF', 'DINNER']);
  assert.equal(stored.diet_type, 'HEALTH_CONSCIOUS');
  assert.deepEqual(stored.tags, ['EGG', 'PANEER', 'KETO', 'NO_CARBS', 'HIGH_PROTEIN']);
  assert.deepEqual(
    stored.ingredients.map((line: any) => [line.name, line.unit, line.quantity_per_serving, line.age_scaling_factor]),
    [['Eggs', 'pcs', 2, null], ['Paneer', 'g', 100, null], ['Butter', 'g', 5, null], ['Onion', 'g', 20, 0.5]],
  );
  // ...and in the database itself, as JSON arrays
  const row = db.prepare('SELECT meal_slots, tags FROM dishes WHERE id = ?').get(dishId) as { meal_slots: string; tags: string };
  assert.equal(row.meal_slots, '["BF","DINNER"]');
  assert.equal(row.tags, '["EGG","PANEER","KETO","NO_CARBS","HIGH_PROTEIN"]');

  // Every tag and both meal slots find it; other slots and diet types do not
  for (const tag of ['EGG', 'PANEER', 'KETO', 'NO_CARBS', 'HIGH_PROTEIN']) {
    assert.equal((await api(`/dishes?tag=${tag}`)).body.length, 1, tag);
  }
  assert.equal((await api('/dishes?meal_slot=BF')).body.length, 1);
  assert.equal((await api('/dishes?meal_slot=DINNER&diet_type=HEALTH_CONSCIOUS')).body.length, 1);
  assert.equal((await api('/dishes?meal_slot=LUNCH')).body.length, 0);
  assert.equal((await api('/dishes?diet_type=REGULAR')).body.length, 0);
  assert.equal((await api('/dishes?tag=VEGAN')).body.length, 0);
});

test('step 4: configure a multi-age family', async () => {
  const family = [
    { name: 'Grandma', age: 70 }, // senior: 0.85
    { name: 'Dad', age: 40, portion_multiplier: 1.5 }, // manual override
    { name: 'Mom', age: 38 }, // adult: 1.0
    { name: 'Teen', age: 15 }, // teen: 1.0
    { name: 'Child', age: 8 }, // 5 to 12: 0.7
    { name: 'Toddler', age: 3 }, // under 5: 0.4
  ];
  for (const member of family) {
    assert.equal((await api('/family-members', post(member))).status, 201);
  }

  const stored = (await api('/family-members')).body;
  assert.deepEqual(
    stored.map((member: any) => [member.name, member.age_group, member.portion_multiplier]),
    [
      ['Grandma', 'SENIOR', 0.85],
      ['Dad', 'TEEN_ADULT', 1.5],
      ['Mom', 'TEEN_ADULT', 1],
      ['Teen', 'TEEN_ADULT', 1],
      ['Child', 'CHILD', 0.7],
      ['Toddler', 'YOUNG_CHILD', 0.4],
    ],
  );
  assert.equal(stored.find((member: any) => member.name === 'Dad').default_portion_multiplier, 1);
});

test('step 5: ingredient quantities scale by age for each member and in total', async () => {
  const scaled = (await api(`/dishes/${dishId}/scaled-ingredients`)).body;
  assert.equal(scaled.total_servings, 5.45);
  assert.deepEqual(scaled.members.map((member: any) => member.name), ['Grandma', 'Dad', 'Mom', 'Teen', 'Child', 'Toddler']);

  const line = (name: string) => scaled.ingredients.find((item: any) => item.name === name);
  //                                             Grandma  Dad  Mom  Teen Child Toddler
  assert.deepEqual(line('Paneer').member_quantities, [85, 150, 100, 100, 70, 40]);
  assert.deepEqual(line('Eggs').member_quantities, [1.7, 3, 2, 2, 1.4, 0.8]);
  // Onion has a 0.5 factor for children and seniors, on top of their smaller portion
  assert.deepEqual(line('Onion').member_quantities, [8.5, 30, 20, 20, 7, 4]);

  const totals = Object.fromEntries(scaled.ingredients.map((item: any) => [item.name, item.required_quantity]));
  assert.deepEqual(totals, MEAL);
  assert.ok(scaled.ingredients.every((item: any) => item.in_stock));
});

test('step 6: the menu generator offers the dish and reports it can be cooked', async () => {
  const menu = (await api('/menu/suggestions?meal_slot=BF&tags=KETO,EGG&match_all_tags=true&check_stock=true')).body;
  assert.equal(menu.singles.length, 1);
  const option = menu.singles[0];
  assert.equal(option.dishes[0].name, 'Paneer Egg Scramble');
  assert.deepEqual(option.matched_tags, ['KETO', 'EGG']);
  assert.deepEqual(option.availability, { can_cook: true, short_ingredients: [] });
  assert.equal(option.ingredients.find((item: any) => item.name === 'Paneer').required_quantity, 545);

  // Wrong part of the day, or a preference the dish does not have: nothing to offer
  assert.deepEqual((await api('/menu/suggestions?meal_slot=LUNCH')).body.singles, []);
  assert.deepEqual((await api('/menu/suggestions?meal_slot=BF&diet_type=REGULAR')).body.singles, []);
});

test('step 7: accepting the menu deducts the exact quantities in the database', async () => {
  const accepted = await api('/menu/accept', post({ dish_ids: [dishId] }));
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.status, 'ACCEPTED');
  assert.deepEqual(
    Object.fromEntries(accepted.body.deductions.map((item: any) => [item.name, item.deducted_quantity])),
    MEAL,
  );

  assert.deepEqual(stockInDatabase(), {
    Eggs: 19.1, // 30 - 10.9
    Paneer: 655, // 1200 - 545
    Butter: 472.75, // 500 - 27.25
    Onion: 1910.5, // 2000 - 89.5
  });
  // Paneer is 45.4% consumed: nothing has reached 85% yet
  assert.deepEqual(accepted.body.newly_flagged, []);
  assert.deepEqual(replenishmentInDatabase(), []);
  assert.deepEqual((await api('/replenishment')).body, []);
});

test('step 8: a second meal takes paneer past 85% consumed, onto the replenishment list', async () => {
  const accepted = await api('/menu/accept', post({ dish_ids: [dishId] }));
  assert.equal(accepted.status, 200);

  assert.deepEqual(stockInDatabase(), { Eggs: 8.2, Paneer: 110, Butter: 445.5, Onion: 1821 });

  // Paneer: (1200 - 110) / 1200 = 0.9083 >= 0.85
  const paneer = accepted.body.deductions.find((item: any) => item.name === 'Paneer');
  assert.deepEqual([paneer.consumed_ratio, paneer.percent_consumed, paneer.newly_flagged], [0.9083, 90.8, true]);
  // Eggs: (30 - 8.2) / 30 = 0.7267, still below the mark
  const eggs = accepted.body.deductions.find((item: any) => item.name === 'Eggs');
  assert.deepEqual([eggs.consumed_ratio, eggs.needs_replenishment], [0.7267, false]);
  assert.deepEqual(accepted.body.newly_flagged.map((item: any) => item.name), ['Paneer']);

  // In the database...
  assert.deepEqual(replenishmentInDatabase(), [{ name: 'Paneer', status: 'PENDING', percent_consumed: 90.8 }]);
  // ...and in the replenishment module, with exact consumed and remaining amounts
  const list = (await api('/replenishment')).body;
  assert.equal(list.length, 1);
  assert.deepEqual(
    [list[0].ingredient_name, list[0].status, list[0].consumed_quantity, list[0].available_quantity, list[0].percent_consumed, list[0].percent_remaining],
    ['Paneer', 'PENDING', 1090, 110, 90.8, 9.2],
  );
  // The pantry shows the same status
  const pantry = (await api('/ingredients')).body;
  assert.equal(pantry.find((item: any) => item.name === 'Paneer').stock_status, 'REORDER');
  assert.equal(pantry.find((item: any) => item.name === 'Eggs').stock_status, 'LOW');
});

test('step 9: a third meal is refused for lack of stock and changes nothing', async () => {
  const menu = (await api('/menu/suggestions?meal_slot=BF&check_stock=true')).body;
  assert.equal(menu.singles[0].availability.can_cook, false);
  assert.deepEqual(menu.singles[0].availability.short_ingredients.map((item: any) => item.name), ['Eggs', 'Paneer']);

  const before = stockInDatabase();
  const refused = await api('/menu/accept', post({ dish_ids: [dishId] }));
  assert.equal(refused.status, 409);
  assert.equal(refused.body.status, 'INSUFFICIENT_STOCK');
  assert.deepEqual(
    refused.body.short_ingredients.map((item: any) => [item.name, item.required_quantity, item.available_quantity, item.shortfall]),
    [['Eggs', 10.9, 8.2, 2.7], ['Paneer', 545, 110, 435]],
  );
  assert.deepEqual(stockInDatabase(), before);
});

test('step 10: add to the shopping list, restock, and the cycle starts again', async () => {
  const [entry] = (await api('/replenishment')).body;
  const added = await api(`/replenishment/${entry.id}`, patch({ status: 'ADDED' }));
  assert.equal(added.body.status, 'ADDED');
  assert.deepEqual((await api('/replenishment?status=PENDING')).body, []);

  // Top up by 1 kg: 110 + 1000 = 1110 g becomes the new baseline
  const restocked = await api(`/ingredients/${ingredientIds.Paneer}/restock`, post({ add_quantity: 1000 }));
  assert.deepEqual(
    [restocked.body.available_quantity, restocked.body.initial_quantity, restocked.body.percent_consumed, restocked.body.stock_status],
    [1110, 1110, 0, 'IN_STOCK'],
  );
  assert.deepEqual(replenishmentInDatabase(), []);
  assert.equal(stockInDatabase().Paneer, 1110);

  // Eggs are still short, so restock those too and the menu is cookable again
  await api(`/ingredients/${ingredientIds.Eggs}/restock`, post({}));
  const menu = (await api('/menu/suggestions?meal_slot=DINNER&check_stock=true')).body;
  assert.equal(menu.singles[0].availability.can_cook, true);
});
