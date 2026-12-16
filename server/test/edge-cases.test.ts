// Edge cases and error handling across modules. Each test gets its own freshly
// seeded app, so they are independent of each other.
//
// Run just this file: node --test server/test/edge-cases.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { errorHandler } from '../src/http.ts';
import { patch, post, put, withFreshApi } from './helpers.ts';

test('malformed requests get clear 4xx responses, never a 500', async () => {
  await withFreshApi(async (api) => {
    const badJson = await api('/dishes', { method: 'POST', body: '{"name": ' });
    assert.deepEqual([badJson.status, badJson.body.error], [400, 'Request body is not valid JSON']);

    // A JSON body that is not an object
    assert.equal((await api('/dishes', post([1, 2]))).status, 400);
    assert.equal((await api('/ingredients', post('text'))).status, 400);
    assert.equal((await api('/family-members', { method: 'POST' })).status, 400);
    assert.equal((await api('/menu/accept', { method: 'POST' })).status, 400);

    // Ids that are not positive whole numbers
    for (const id of ['abc', '0', '-1', '1.5']) {
      assert.equal((await api(`/dishes/${id}`)).status, 400, id);
      assert.equal((await api(`/ingredients/${id}`, patch({ available_quantity: 1 }))).status, 400, id);
      assert.equal((await api(`/family-members/${id}`, { method: 'DELETE' })).status, 400, id);
    }

    const unknown = await api('/no-such-thing');
    assert.equal(unknown.status, 404);
    assert.match(unknown.body.error, /No route/);
    assert.equal((await api('/dishes/1', patch({}))).status, 404); // no PATCH on dishes
  });
});

test('a database constraint violation is reported as a conflict, not a server error', () => {
  let status = 0;
  let body: any;
  const res = { status: (code: number) => ((status = code), res), json: (value: unknown) => ((body = value), res) };
  const error = Object.assign(new Error('UNIQUE constraint failed: ingredients.name'), { code: 'ERR_SQLITE_ERROR' });
  errorHandler(error, {} as any, res as any, () => {});
  assert.deepEqual([status, body], [409, { error: 'That change conflicts with existing data.' }]);
});

test('absurd quantities are rejected', async () => {
  await withFreshApi(async (api) => {
    const dish = (await api('/dishes')).body[0];
    const recipe = dish.ingredients.map((line: any) => ({ ingredient_id: line.ingredient_id, quantity_per_serving: line.quantity_per_serving }));
    const update = (changes: object) => api(`/dishes/${dish.id}`, put({ ...dish, ingredients: recipe, ...changes }));

    assert.equal((await api('/ingredients', post({ name: 'Too Much', unit: 'g', initial_quantity: 1_000_001 }))).status, 400);
    assert.equal((await api('/ingredients/1/restock', post({ add_quantity: 1_000_000 }))).status, 400); // would exceed the limit
    assert.equal((await update({ base_servings: 101 })).status, 400);
    assert.equal((await update({ ingredients: [{ ...recipe[0], quantity_per_serving: 1_000_001 }] })).status, 400);
    assert.equal((await update({ ingredients: [{ ...recipe[0], age_scaling_factor: 5.5 }] })).status, 400);
    assert.equal((await update({ ingredients: [{ ...recipe[0], quantity_per_serving: Number.NaN }] })).status, 400);
    assert.equal((await update({})).status, 200, 'the unchanged dish is still valid');
  });
});

test('the 85% mark is inclusive: exactly 85% consumed is flagged, just under is not', async () => {
  await withFreshApi(async (api) => {
    const create = async (name: string, unit: string, initial: number) => (await api('/ingredients', post({ name, unit, initial_quantity: initial }))).body.id;
    const setAvailable = async (id: number, quantity: number) => (await api(`/ingredients/${id}`, patch({ available_quantity: quantity }))).body;
    const listed = async (id: number) => (await api('/replenishment')).body.some((entry: any) => entry.ingredient_id === id);

    const flour = await create('Test Flour', 'g', 1000);
    assert.equal((await setAvailable(flour, 150.01)).needs_reorder, false); // 84.999% consumed
    assert.equal(await listed(flour), false);
    assert.equal((await setAvailable(flour, 150)).needs_reorder, true); // exactly 85%
    assert.equal(await listed(flour), true);

    // Values that do not divide cleanly in floating point: (3 - 0.45) / 3 and (0.7 - 0.105) / 0.7
    const saffron = await create('Test Saffron', 'g', 3);
    assert.equal((await setAvailable(saffron, 0.45)).needs_reorder, true);
    const vanilla = await create('Test Vanilla', 'ml', 0.7);
    assert.equal((await setAvailable(vanilla, 0.105)).needs_reorder, true);

    // Using more keeps one entry, refreshed, not a duplicate
    await setAvailable(flour, 50);
    const entries = (await api('/replenishment')).body.filter((entry: any) => entry.ingredient_id === flour);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].percent_consumed, 95);

    // Deleting a flagged ingredient takes its entry with it
    assert.equal((await api(`/ingredients/${flour}`, { method: 'DELETE' })).status, 204);
    assert.equal(await listed(flour), false);
  });
});

test('accepting a combo is all-or-nothing: one short dish blocks the whole deduction', async () => {
  await withFreshApi(async (api, db) => {
    const dishes = (await api('/dishes')).body;
    const idOf = (name: string) => dishes.find((dish: any) => dish.name === name).id;
    const snapshot = () => JSON.stringify(db.prepare('SELECT id, available_quantity FROM ingredients ORDER BY id').all());
    const replenishment = () => JSON.stringify(db.prepare('SELECT ingredient_id, percent_consumed, status FROM replenishment_list ORDER BY id').all());

    const before = [snapshot(), replenishment()];
    // Curd Rice is fine on its own; Paneer Bhurji needs 450 g of paneer and there is 100 g
    const refused = await api('/menu/accept', post({ dish_ids: [idOf('Curd Rice'), idOf('Paneer Bhurji')] }));
    assert.equal(refused.status, 409);
    assert.deepEqual(refused.body.short_ingredients.map((item: any) => item.name), ['Paneer']);
    assert.deepEqual([snapshot(), replenishment()], before, 'no rice or curd was deducted either');

    // The same dish listed twice is cooked once
    const once = await api('/menu/accept', post({ dish_ids: [idOf('Curd Rice'), idOf('Curd Rice')] }));
    assert.equal(once.body.dishes.length, 1);
    assert.equal(once.body.deductions.find((item: any) => item.name === 'Curd').deducted_quantity, 675); // 150 g x 4.5
  });
});

test('repeated meals deduct exactly, with no floating-point drift', async () => {
  await withFreshApi(async (api, db) => {
    const chai = (await api('/dishes')).body.find((dish: any) => dish.name === 'Masala Chai');
    for (let meal = 0; meal < 3; meal++) {
      assert.equal((await api('/menu/accept', post({ dish_ids: [chai.id] }))).status, 200);
    }
    const stock = Object.fromEntries(
      (db.prepare("SELECT name, available_quantity FROM ingredients WHERE name IN ('Milk', 'Tea Leaves', 'Sugar')").all() as any[]).map((row) => [
        row.name,
        row.available_quantity,
      ]),
    );
    assert.deepEqual(stock, {
      Milk: 1150, // 2500 - 3 x (100 x 4.5)
      'Tea Leaves': 265.125, // 300 - 3 x 11.625 (tea is halved for the child and the senior)
      Sugar: 1292, // 1400 - 3 x (8 x 4.5)
    });
  });
});

test('changing the family changes what a meal needs', async () => {
  await withFreshApi(async (api) => {
    const poha = (await api('/dishes')).body.find((dish: any) => dish.name === 'Kanda Poha');
    const pohaNeeded = async () =>
      (await api(`/dishes/${poha.id}/scaled-ingredients`)).body.ingredients.find((line: any) => line.name === 'Poha').required_quantity;
    assert.equal(await pohaNeeded(), 270); // 60 g x 4.5 servings

    // A guest joins: a 10-year-old adds 0.7 servings
    const guest = (await api('/family-members', post({ name: 'Cousin', age: 10 }))).body;
    assert.equal(await pohaNeeded(), 312);
    // Their 13th birthday moves them to a full portion
    await api(`/family-members/${guest.id}`, put({ name: 'Cousin', age: 13 }));
    assert.equal(await pohaNeeded(), 330);
    // A manual override wins over the age rule
    await api(`/family-members/${guest.id}`, put({ name: 'Cousin', age: 13, portion_multiplier: 0.5 }));
    assert.equal(await pohaNeeded(), 300);
    await api(`/family-members/${guest.id}`, { method: 'DELETE' });
    assert.equal(await pohaNeeded(), 270);
  });
});

test('with no family configured, menus show zero quantities and cannot be accepted', async () => {
  await withFreshApi(async (api, db) => {
    for (const member of (await api('/family-members')).body) {
      await api(`/family-members/${member.id}`, { method: 'DELETE' });
    }
    const menu = (await api('/menu/suggestions?meal_slot=LUNCH&check_stock=true')).body;
    assert.equal(menu.total_servings, 0);
    assert.deepEqual(menu.members, []);
    assert.ok(menu.singles.length > 0);
    assert.ok(menu.singles.every((option: any) => option.ingredients.every((line: any) => line.required_quantity === 0)));

    const before = JSON.stringify(db.prepare('SELECT id, available_quantity FROM ingredients ORDER BY id').all());
    const refused = await api('/menu/accept', post({ dish_ids: [menu.singles[0].dishes[0].id] }));
    assert.equal(refused.status, 400);
    assert.match(refused.body.error, /No family members/);
    assert.equal(JSON.stringify(db.prepare('SELECT id, available_quantity FROM ingredients ORDER BY id').all()), before);
  });
});

test('editing or deleting a dish is reflected in the menu, and never touches stock', async () => {
  await withFreshApi(async (api, db) => {
    const stock = () => JSON.stringify(db.prepare('SELECT id, available_quantity FROM ingredients ORDER BY id').all());
    const before = stock();
    const lunchNames = async () => (await api('/menu/suggestions?meal_slot=LUNCH')).body.singles.map((option: any) => option.dishes[0].name);

    const upma = (await api('/dishes')).body.find((dish: any) => dish.name === 'Rava Upma');
    assert.ok(!(await lunchNames()).includes('Rava Upma'));
    const recipe = upma.ingredients.map((line: any) => ({ ingredient_id: line.ingredient_id, quantity_per_serving: line.quantity_per_serving }));
    await api(`/dishes/${upma.id}`, put({ ...upma, meal_slots: ['BF', 'LUNCH'], ingredients: recipe }));
    assert.ok((await lunchNames()).includes('Rava Upma'));

    assert.equal((await api(`/dishes/${upma.id}`, { method: 'DELETE' })).status, 204);
    assert.ok(!(await lunchNames()).includes('Rava Upma'));
    assert.equal((db.prepare('SELECT COUNT(*) AS count FROM dish_ingredients WHERE dish_id = ?').get(upma.id) as any).count, 0);
    assert.equal(stock(), before);
  });
});
