// Dish catalog: CRUD, tags, meal slots, search
// Run just this file: node --test server/test/dishes.test.ts
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { startTestApp } from './helpers.ts';

// One seeded app shared by the tests in this file, which run in order
const app = await startTestApp();
const { api, db } = app;
after(() => app.close());

test('every meal slot has seeded dishes, and filters combine', async () => {
  for (const slot of ['BF', 'LUNCH', 'DINNER', 'MID_DAY_SNACK']) {
    const { body } = await api(`/dishes?meal_slot=${slot}`);
    assert.ok(body.length >= 5, `${slot} has ${body.length} dishes`);
    assert.ok(body.every((dish: any) => dish.meal_slots.includes(slot)));
  }
  const { body: keto } = await api('/dishes?diet_type=HEALTH_CONSCIOUS&tag=keto');
  assert.ok(keto.length > 0);
  assert.ok(keto.every((dish: any) => dish.diet_type === 'HEALTH_CONSCIOUS' && dish.tags.includes('KETO')));

  assert.equal((await api('/dishes?meal_slot=BRUNCH')).status, 400);
});

test('dish CRUD: create, search, update, delete', async () => {
  const { body: pantry } = await api('/ingredients');
  const idOf = (name: string) => pantry.find((item: any) => item.name === name).id;

  const draft = {
    name: '  Paneer Paratha ',
    meal_slots: ['DINNER', 'BF'],
    diet_type: 'REGULAR',
    tags: ['paneer', 'Kid friendly', 'PANEER'],
    base_servings: 4,
    ingredients: [
      { ingredient_id: idOf('Whole Wheat Atta'), quantity_per_serving: 80 },
      { ingredient_id: idOf('Paneer'), quantity_per_serving: 60 },
      { ingredient_id: idOf('Green Chilli'), quantity_per_serving: 2, age_scaling_factor: 0.5 },
    ],
  };
  const created = await api('/dishes', { method: 'POST', body: JSON.stringify(draft) });
  assert.equal(created.status, 201);
  assert.equal(created.body.name, 'Paneer Paratha');
  assert.deepEqual(created.body.meal_slots, ['BF', 'DINNER']);
  assert.deepEqual(created.body.tags, ['PANEER', 'KID_FRIENDLY']);
  assert.deepEqual(
    created.body.ingredients.map((line: any) => [line.name, line.quantity_per_serving, line.age_scaling_factor]),
    [['Whole Wheat Atta', 80, null], ['Paneer', 60, null], ['Green Chilli', 2, 0.5]],
  );
  const id = created.body.id;

  // Search matches dish names and ingredient names; the list carries each recipe
  const byName = (await api('/dishes?q=paratha')).body.map((dish: any) => dish.name);
  assert.deepEqual(byName, ['Aloo Paratha with Curd', 'Paneer Paratha']);
  const byIngredient = (await api('/dishes?q=makhana')).body;
  assert.deepEqual(byIngredient.map((dish: any) => dish.name), ['Roasted Makhana']);
  assert.equal(byIngredient[0].ingredients.length, 2);
  assert.equal((await api('/dishes?tag=kid%20friendly')).body.length, 1);

  // Duplicate names are rejected, case-insensitively
  const duplicate = await api('/dishes', { method: 'POST', body: JSON.stringify({ ...draft, name: 'paneer paratha' }) });
  assert.equal(duplicate.status, 409);

  // Update replaces the whole recipe
  const updated = await api(`/dishes/${id}`, {
    method: 'PUT',
    body: JSON.stringify({
      ...draft,
      name: 'Paneer Paratha',
      diet_type: 'HEALTH_CONSCIOUS',
      tags: [],
      ingredients: [{ ingredient_id: idOf('Paneer'), quantity_per_serving: 90 }],
    }),
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.diet_type, 'HEALTH_CONSCIOUS');
  assert.deepEqual(updated.body.tags, []);
  assert.deepEqual(updated.body.ingredients.map((line: any) => [line.name, line.quantity_per_serving]), [['Paneer', 90]]);

  assert.equal((await api(`/dishes/${id}`, { method: 'DELETE' })).status, 204);
  assert.equal((await api(`/dishes/${id}`)).status, 404);
  assert.equal((await api(`/dishes/${id}`, { method: 'PUT', body: JSON.stringify(draft) })).status, 404);
});

test('dish input is validated', async () => {
  const valid = {
    name: 'Test Dish',
    meal_slots: ['LUNCH'],
    diet_type: 'REGULAR',
    tags: [],
    ingredients: [{ ingredient_id: 1, quantity_per_serving: 10 }],
  };
  const bad: Record<string, unknown>[] = [
    { ...valid, name: '   ' },
    { ...valid, meal_slots: [] },
    { ...valid, meal_slots: ['BRUNCH'] },
    { ...valid, diet_type: 'VEGAN' },
    { ...valid, tags: ['!!!'] },
    { ...valid, base_servings: 0 },
    { ...valid, ingredients: [] },
    { ...valid, ingredients: [{ ingredient_id: 1, quantity_per_serving: 0 }] },
    { ...valid, ingredients: [{ ingredient_id: 99999, quantity_per_serving: 5 }] },
    { ...valid, ingredients: [valid.ingredients[0], valid.ingredients[0]] },
  ];
  for (const body of bad) {
    const res = await api('/dishes', { method: 'POST', body: JSON.stringify(body) });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  const { body: dishes } = await api('/dishes');
  assert.ok(!dishes.some((dish: any) => dish.name === 'Test Dish'));
});
