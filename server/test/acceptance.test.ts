// Accepting a menu: stock deduction and the 85% rule
// Run just this file: node --test server/test/acceptance.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withFreshApi } from './helpers.ts';

test('accept menu: deducts scaled quantities and flags ingredients at 85% consumed', async () => {
  await withFreshApi(async (call) => {
    const dishes = (await call('/dishes')).body;
    const poha = dishes.find((dish: any) => dish.name === 'Kanda Poha');
    const stockOf = async (name: string) => (await call('/ingredients')).body.find((item: any) => item.name === name);
    const accept = (body: unknown) => call('/menu/accept', { method: 'POST', body: JSON.stringify(body) });

    assert.equal((await stockOf('Poha')).available_quantity, 400);
    const result = await accept({ dish_ids: [poha.id] });
    assert.equal(result.status, 200);
    assert.equal(result.body.status, 'ACCEPTED');
    assert.equal(result.body.total_servings, 4.5);
    assert.equal(result.body.deductions.length, 10);

    // Poha: 60 g x 4.5 servings = 270 g, leaving 130 of 1000 g: (1000 - 130) / 1000 = 0.87 consumed
    const line = result.body.deductions.find((item: any) => item.name === 'Poha');
    assert.deepEqual(
      [line.required_quantity, line.deducted_quantity, line.available_before, line.available_after, line.consumed_ratio, line.percent_consumed],
      [270, 270, 400, 130, 0.87, 87],
    );
    assert.deepEqual([line.needs_replenishment, line.newly_flagged], [true, true]);
    assert.deepEqual(result.body.newly_flagged.map((item: any) => item.name), ['Poha']);
    assert.deepEqual(result.body.short_ingredients, []);

    // Chilli is halved for the child and the senior: 2 x (1.25 + 1 + 1 + 0.4 x 0.5 + 0.85 x 0.5) = 7.75 g
    const chilli = result.body.deductions.find((item: any) => item.name === 'Green Chilli');
    assert.deepEqual([chilli.deducted_quantity, chilli.available_after, chilli.newly_flagged], [7.75, 82.25, false]);

    // The pantry and the replenishment list reflect it
    assert.equal((await stockOf('Poha')).available_quantity, 130);
    const entry = (await call('/replenishment')).body.find((item: any) => item.ingredient_name === 'Poha');
    assert.deepEqual(
      [entry.status, entry.percent_consumed, entry.percent_remaining, entry.consumed_quantity, entry.available_quantity],
      ['PENDING', 87, 13, 870, 130],
    );
  });
});

test('accept menu: insufficient stock is refused untouched, or used up when allowed, never negative', async () => {
  await withFreshApi(async (call) => {
    const dishes = (await call('/dishes')).body;
    const idOf = (name: string) => dishes.find((dish: any) => dish.name === name).id;
    const snapshot = async () =>
      Object.fromEntries((await call('/ingredients')).body.map((item: any) => [item.name, item.available_quantity]));
    const accept = (body: unknown) => call('/menu/accept', { method: 'POST', body: JSON.stringify(body) });

    // Paneer Bhurji needs 450 g of paneer; the pantry has 100 g
    const before = await snapshot();
    const refused = await accept({ dish_ids: [idOf('Paneer Bhurji')] });
    assert.equal(refused.status, 409);
    assert.equal(refused.body.status, 'INSUFFICIENT_STOCK');
    assert.deepEqual(
      refused.body.short_ingredients.map((item: any) => [item.name, item.required_quantity, item.available_quantity, item.shortfall]),
      [['Paneer', 450, 100, 350]],
    );
    assert.deepEqual(await snapshot(), before, 'a refused menu changes nothing');

    const forced = await accept({ dish_ids: [idOf('Paneer Bhurji')], allow_shortfall: true });
    assert.equal(forced.status, 200);
    const paneer = forced.body.deductions.find((item: any) => item.name === 'Paneer');
    assert.deepEqual(
      [paneer.required_quantity, paneer.deducted_quantity, paneer.available_after, paneer.consumed_ratio, paneer.newly_flagged],
      [450, 100, 0, 1, false], // already on the list from the seed, so not newly flagged
    );
    assert.deepEqual(forced.body.short_ingredients.map((item: any) => item.name), ['Paneer']);
    const after = await snapshot();
    assert.equal(after['Paneer'], 0);
    assert.ok(Object.values(after).every((quantity) => (quantity as number) >= 0));
    assert.equal(after['Onion'], before['Onion'] - 135); // 30 g x 4.5: the rest was deducted in full

    // A subset of the family needs less
    const riceBefore = after['Basmati Rice'];
    const family = (await call('/family-members')).body;
    const meera = family.find((member: any) => member.name === 'Meera').id;
    const solo = await accept({ dish_ids: [idOf('Curd Rice')], member_ids: [meera] });
    assert.equal(solo.body.total_servings, 1);
    assert.equal((await snapshot())['Basmati Rice'], riceBefore - 70);
  });
});

test('accept menu: a combo is deducted as one meal, and bad requests are rejected', async () => {
  await withFreshApi(async (call) => {
    const dishes = (await call('/dishes')).body;
    const idOf = (name: string) => dishes.find((dish: any) => dish.name === name).id;
    const accept = (body: unknown) => call('/menu/accept', { method: 'POST', body: JSON.stringify(body) });

    // Curd Rice (150 g curd) + Cucumber Raita (100 g curd) per serving, x 4.5 servings
    const combo = await accept({ dish_ids: [idOf('Curd Rice'), idOf('Cucumber Raita')] });
    assert.equal(combo.status, 200);
    assert.deepEqual(combo.body.dishes.map((dish: any) => dish.name), ['Curd Rice', 'Cucumber Raita']);
    const curd = combo.body.deductions.find((item: any) => item.name === 'Curd');
    assert.deepEqual([curd.deducted_quantity, curd.available_before, curd.available_after], [1125, 1200, 75]);
    // 75 of 2000 g left: 96.25% consumed, so curd is flagged
    assert.deepEqual([curd.consumed_ratio, curd.newly_flagged], [0.9625, true]);
    assert.equal(combo.body.deductions.filter((item: any) => item.name === 'Curd').length, 1);

    for (const body of [{}, { dish_ids: [] }, { dish_ids: ['1'] }, { dish_ids: [1, 2, 3, 4, 5] }, { dish_ids: [1], allow_shortfall: 'yes' }, { dish_ids: [1], member_ids: [999] }]) {
      assert.equal((await accept(body)).status, 400, JSON.stringify(body));
    }
    assert.equal((await accept({ dish_ids: [99999] })).status, 404);
  });
});
