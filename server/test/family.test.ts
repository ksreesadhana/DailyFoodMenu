// Family configurator and age-based portion scaling
// Run just this file: node --test server/test/family.test.ts
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { quantityForMember } from '../src/domain/portions.ts';
import { createPortionCalculator } from '../src/services/portion-calculator.ts';
import { startTestApp } from './helpers.ts';

// One seeded app shared by the tests in this file, which run in order
const app = await startTestApp();
const { api, db } = app;
after(() => app.close());

test('age rules: under 5 at 0.4, 5-12 at 0.7, 13-64 at 1.0, 65+ at 0.85, override wins', () => {
  const rice = { quantity_per_serving: 100, age_scaling_factor: null };
  const expected: [age: number, quantity: number][] = [
    [0, 40], [4, 40], [5, 70], [12, 70], [13, 100], [64, 100], [65, 85], [90, 85],
  ];
  for (const [age, quantity] of expected) {
    assert.equal(quantityForMember(rice, { age }), quantity, `age ${age}`);
  }
  assert.equal(quantityForMember(rice, { age: 4, portion_multiplier: 0.6 }), 60);
  assert.equal(quantityForMember(rice, { age: 40, portion_multiplier: null }), 100);
});

test('a recipe line age factor applies only to children and seniors', () => {
  const chilli = { quantity_per_serving: 2, age_scaling_factor: 0.5 };
  assert.equal(quantityForMember(chilli, { age: 35 }), 2);
  assert.equal(quantityForMember(chilli, { age: 15 }), 2);
  assert.equal(quantityForMember(chilli, { age: 4 }), 0.4);
  assert.equal(quantityForMember(chilli, { age: 68 }), 0.85);
  assert.equal(quantityForMember(chilli, { age: 35, portion_multiplier: 1.25 }), 2.5);
});

test('calculateScaledIngredients returns exact household quantities for one meal', async () => {
  const { body: dishes } = await api('/dishes');
  const poha = dishes.find((dish: any) => dish.name === 'Kanda Poha');
  const calculator = createPortionCalculator(db);

  // Two adults, a 7-year-old and a 70-year-old: 1 + 1 + 0.7 + 0.85 = 3.55 servings
  const result = calculator.calculateScaledIngredients(poha.id, [{ age: 40 }, { age: 38 }, { age: 7 }, { age: 70 }])!;
  assert.equal(result.dish_name, 'Kanda Poha');
  assert.equal(result.total_servings, 3.55);
  const required = Object.fromEntries(result.ingredients.map((line) => [line.name, line.required_quantity]));
  assert.equal(required['Poha'], 213); // 60 g x 3.55
  assert.equal(required['Lemon'], 0.8875); // 0.25 pcs x 3.55
  // Chilli is halved for the child and the senior: 2 x (1 + 1 + 0.7 x 0.5 + 0.85 x 0.5)
  assert.equal(required['Green Chilli'], 5.55);
  assert.equal(result.ingredients.length, 10);
  assert.ok(result.ingredients.every((line) => line.in_stock === line.available_quantity >= line.required_quantity));

  // A manual override replaces the age rule
  const hungry = calculator.calculateScaledIngredients(poha.id, [{ age: 7, portion_multiplier: 1.5 }])!;
  assert.equal(hungry.ingredients.find((line) => line.name === 'Poha')!.required_quantity, 90);

  assert.equal(calculator.calculateScaledIngredients(poha.id, [])!.ingredients[0].required_quantity, 0);
  assert.equal(calculator.calculateScaledIngredients(99999, [{ age: 30 }]), null);
});

test('scaled-ingredients endpoint uses the stored household, or a subset of it', async () => {
  const { body: dishes } = await api('/dishes');
  const poha = dishes.find((dish: any) => dish.name === 'Kanda Poha');
  const { body: family } = await api('/family-members');

  // Arjun 1.25 (override) + Meera 1.0 + Kabir 1.0 + Anaya 0.4 + Savitri 0.85 = 4.5 servings
  const { body } = await api(`/dishes/${poha.id}/scaled-ingredients`);
  assert.equal(body.total_servings, 4.5);
  assert.equal(body.members.length, 5);
  assert.equal(body.ingredients.find((line: any) => line.name === 'Poha').required_quantity, 270);

  const adults = family.filter((member: any) => ['Arjun', 'Meera'].includes(member.name)).map((member: any) => member.id);
  const subset = await api(`/dishes/${poha.id}/scaled-ingredients?member_ids=${adults.join(',')}`);
  assert.equal(subset.body.total_servings, 2.25);
  assert.equal(subset.body.ingredients.find((line: any) => line.name === 'Poha').required_quantity, 135);

  assert.equal((await api(`/dishes/${poha.id}/scaled-ingredients?member_ids=999`)).status, 400);
  assert.equal((await api('/dishes/9999/scaled-ingredients')).status, 404);
  assert.equal((await api('/dishes/9999')).status, 404);
});

test('family member CRUD with age rules and manual override', async () => {
  const created = await api('/family-members', { method: 'POST', body: JSON.stringify({ name: ' Riya ', age: 9 }) });
  assert.equal(created.status, 201);
  const id = created.body.id;
  assert.deepEqual(
    [created.body.name, created.body.age_group, created.body.portion_multiplier, created.body.portion_multiplier_override],
    ['Riya', 'CHILD', 0.7, null],
  );

  const put = (body: unknown) => api(`/family-members/${id}`, { method: 'PUT', body: JSON.stringify(body) });
  // A birthday into the next age group changes the multiplier
  const teen = await put({ name: 'Riya', age: 13 });
  assert.deepEqual([teen.body.age_group, teen.body.portion_multiplier], ['TEEN_ADULT', 1]);
  // Manual override
  const custom = await put({ name: 'Riya', age: 13, portion_multiplier: 1.3 });
  assert.deepEqual(
    [custom.body.portion_multiplier, custom.body.portion_multiplier_override, custom.body.default_portion_multiplier],
    [1.3, 1.3, 1],
  );
  // Clearing the override goes back to the age rule
  const cleared = await put({ name: 'Riya', age: 13, portion_multiplier: null });
  assert.deepEqual([cleared.body.portion_multiplier, cleared.body.portion_multiplier_override], [1, null]);

  for (const body of [
    { name: '', age: 9 },
    { name: 'X', age: -1 },
    { name: 'X', age: 9.5 },
    { name: 'X', age: 121 },
    { name: 'X', age: 9, portion_multiplier: 0 },
    { name: 'X', age: 9, portion_multiplier: 6 },
  ]) {
    assert.equal((await api('/family-members', { method: 'POST', body: JSON.stringify(body) })).status, 400, JSON.stringify(body));
  }

  assert.equal((await api(`/family-members/${id}`, { method: 'DELETE' })).status, 204);
  assert.equal((await put({ name: 'Riya', age: 13 })).status, 404);
  assert.equal((await api('/family-members')).body.length, 5);
});
