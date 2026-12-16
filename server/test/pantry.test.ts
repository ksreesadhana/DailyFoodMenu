// Pantry inventory and the replenishment list
// Run just this file: node --test server/test/pantry.test.ts
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { startTestApp } from './helpers.ts';

// One seeded app shared by the tests in this file, which run in order
const app = await startTestApp();
const { api, db } = app;
after(() => app.close());

test('seeded low stock is on the replenishment list', async () => {
  const { body } = await api('/replenishment');
  const names = body.map((entry: any) => entry.ingredient_name).sort();
  assert.deepEqual(names, ['Almonds', 'Moong Dal', 'Paneer', 'Rolled Oats', 'Tomato']);
  assert.ok(body.every((entry: any) => entry.status === 'PENDING' && entry.percent_consumed >= 75));
});

test('crossing the threshold adds an entry; restocking removes it', async () => {
  const { body: ingredients } = await api('/ingredients');
  const rice = ingredients.find((item: any) => item.name === 'Basmati Rice');
  assert.equal(rice.needs_reorder, false);

  // 5000 g initial at a 0.15 threshold: 751 g left is fine, 750 g triggers
  await api(`/ingredients/${rice.id}`, { method: 'PATCH', body: JSON.stringify({ available_quantity: 751 }) });
  let list = (await api('/replenishment')).body;
  assert.ok(!list.some((entry: any) => entry.ingredient_id === rice.id));

  const patched = await api(`/ingredients/${rice.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ available_quantity: 750 }),
  });
  assert.equal(patched.body.needs_reorder, true);
  list = (await api('/replenishment')).body;
  const entry = list.find((item: any) => item.ingredient_id === rice.id);
  assert.equal(entry.percent_consumed, 85);

  const added = await api(`/replenishment/${entry.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'ADDED' }) });
  assert.equal(added.body.status, 'ADDED');

  const restocked = await api(`/ingredients/${rice.id}/restock`, { method: 'POST', body: '{}' });
  assert.equal(restocked.body.available_quantity, 5000);
  list = (await api('/replenishment')).body;
  assert.ok(!list.some((item: any) => item.ingredient_id === rice.id));
});

test('invalid input is rejected', async () => {
  assert.equal((await api('/ingredients/1', { method: 'PATCH', body: JSON.stringify({ available_quantity: -1 }) })).status, 400);
  assert.equal((await api('/ingredients/1', { method: 'PATCH', body: '{bad json' })).status, 400);
  assert.equal((await api('/replenishment/1', { method: 'PATCH', body: JSON.stringify({ status: 'DONE' }) })).status, 400);
  assert.equal((await api('/nope')).status, 404);
});

test('ingredient lifecycle: create full, consume, top up, refill, delete', async () => {
  const created = await api('/ingredients', {
    method: 'POST',
    body: JSON.stringify({ name: ' Jaggery ', unit: 'g', initial_quantity: 1000 }),
  });
  assert.equal(created.status, 201);
  const id = created.body.id;
  assert.deepEqual(
    [created.body.name, created.body.available_quantity, created.body.initial_quantity, created.body.reorder_threshold_ratio],
    ['Jaggery', 1000, 1000, 0.15],
  );
  assert.deepEqual([created.body.percent_remaining, created.body.percent_consumed, created.body.stock_status], [100, 0, 'IN_STOCK']);

  const setAvailable = async (quantity: number) =>
    (await api(`/ingredients/${id}`, { method: 'PATCH', body: JSON.stringify({ available_quantity: quantity }) })).body;
  assert.equal((await setAvailable(300)).stock_status, 'LOW');
  assert.equal((await setAvailable(150)).stock_status, 'REORDER');
  const empty = await setAvailable(0);
  assert.deepEqual([empty.stock_status, empty.percent_consumed, empty.percent_remaining], ['OUT_OF_STOCK', 100, 0]);

  // Top up adds to what is left and resets the baseline
  await setAvailable(100);
  const toppedUp = await api(`/ingredients/${id}/restock`, { method: 'POST', body: JSON.stringify({ add_quantity: 500 }) });
  assert.deepEqual(
    [toppedUp.body.available_quantity, toppedUp.body.initial_quantity, toppedUp.body.percent_consumed, toppedUp.body.stock_status],
    [600, 600, 0, 'IN_STOCK'],
  );
  let list = (await api('/replenishment')).body;
  assert.ok(!list.some((entry: any) => entry.ingredient_id === id));

  // Refill goes back up to the current baseline
  await setAvailable(200);
  const refilled = await api(`/ingredients/${id}/restock`, { method: 'POST', body: '{}' });
  assert.deepEqual([refilled.body.available_quantity, refilled.body.initial_quantity], [600, 600]);

  for (const body of [
    { name: 'jaggery', unit: 'g', initial_quantity: 5 },
  ]) {
    assert.equal((await api('/ingredients', { method: 'POST', body: JSON.stringify(body) })).status, 409);
  }
  for (const body of [
    { name: '', unit: 'g', initial_quantity: 5 },
    { name: 'Saffron', unit: 'kg', initial_quantity: 5 },
    { name: 'Saffron', unit: 'g', initial_quantity: 0 },
    { name: 'Saffron', unit: 'g', initial_quantity: 5, reorder_threshold_ratio: 1 },
  ]) {
    assert.equal((await api('/ingredients', { method: 'POST', body: JSON.stringify(body) })).status, 400, JSON.stringify(body));
  }
  assert.equal((await api(`/ingredients/${id}/restock`, { method: 'POST', body: JSON.stringify({ add_quantity: -5 }) })).status, 400);

  assert.equal((await api(`/ingredients/${id}`, { method: 'DELETE' })).status, 204);
  const { body: pantry } = await api('/ingredients');
  assert.ok(!pantry.some((item: any) => item.id === id));

  // An ingredient used by a recipe cannot be deleted
  const onion = pantry.find((item: any) => item.name === 'Onion');
  const refused = await api(`/ingredients/${onion.id}`, { method: 'DELETE' });
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /used in/);
});
