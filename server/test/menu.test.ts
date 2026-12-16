// Menu generator: filters, ranking, stock check, combos
// Run just this file: node --test server/test/menu.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withFreshApp, names } from './helpers.ts';

test('menu: slot, diet type and tag filters', async () => {
  await withFreshApp(async (menu) => {
    const breakfast = (await menu('meal_slot=BF')).body;
    assert.ok(breakfast.singles.length >= 8);
    assert.ok(breakfast.singles.every((option: any) => option.dishes[0].meal_slots.includes('BF')));
    assert.equal(breakfast.singles[0].availability, null);
    assert.equal(breakfast.total_servings, 4.5);
    assert.equal(breakfast.members.length, 5);

    const eggs = (await menu('meal_slot=BF&tags=EGG')).body;
    assert.deepEqual(names(eggs.singles), ['Bread Omelette', 'Egg Bhurji', 'Masala Omelette']);

    const healthy = (await menu('meal_slot=DINNER&diet_type=HEALTH_CONSCIOUS&tags=KETO')).body;
    assert.ok(healthy.singles.length >= 3);
    for (const option of [...healthy.singles, ...healthy.combos]) {
      assert.ok(option.dishes.every((dish: any) => dish.diet_type === 'HEALTH_CONSCIOUS' && dish.tags.includes('KETO')));
    }

    // Any-tag mode ranks dishes matching more tags first; all-tag mode requires every tag
    const either = (await menu('meal_slot=DINNER&tags=EGG,HIGH_PROTEIN')).body;
    const matched = either.singles.map((option: any) => option.matched_tags.length);
    assert.deepEqual(matched, [...matched].sort((a, b) => b - a));
    assert.equal(matched[0], 2);
    assert.equal(matched.at(-1), 1);
    const both = (await menu('meal_slot=DINNER&tags=EGG,HIGH_PROTEIN&match_all_tags=true')).body;
    assert.deepEqual(names(both.singles), ['Egg Bhurji', 'Egg Curry with Roti']);
    assert.deepEqual((await menu('meal_slot=DINNER&tags=EGG,PANEER&match_all_tags=true')).body.singles, []);

    assert.equal((await menu('')).status, 400);
    assert.equal((await menu('meal_slot=BRUNCH')).status, 400);
    assert.equal((await menu('meal_slot=BF&check_stock=yes')).status, 400);
  });
});

test('menu: stock check ranks cookable dishes first and flags short ingredients', async () => {
  await withFreshApp(async (menu) => {
    const { singles } = (await menu('meal_slot=DINNER&check_stock=true')).body;
    const canCook = singles.map((option: any) => option.availability.can_cook);
    assert.ok(canCook.includes(true) && canCook.includes(false));
    assert.equal(canCook.lastIndexOf(true) < canCook.indexOf(false), true, 'cookable options come first');

    // Seeded pantry has 100 g paneer; Paneer Bhurji needs 100 g x 4.5 servings
    const bhurji = singles.find((option: any) => option.dishes[0].name === 'Paneer Bhurji');
    assert.equal(bhurji.availability.can_cook, false);
    assert.deepEqual(bhurji.availability.short_ingredients, [
      { ingredient_id: bhurji.availability.short_ingredients[0].ingredient_id, name: 'Paneer', unit: 'g', required_quantity: 450, available_quantity: 100, shortfall: 350 },
    ]);

    // Breakdown: per member shares add up to the total
    const paneer = bhurji.ingredients.find((line: any) => line.name === 'Paneer');
    // Savitri 0.85, Arjun 1.25, Meera 1, Kabir 1, Anaya 0.4
    assert.deepEqual(paneer.member_quantities, [85, 125, 100, 100, 40]);
    assert.equal(paneer.required_quantity, 450);

    // With only the two youngest eating, less is needed
    const { body: family } = await (async () => {
      const res = await menu('meal_slot=DINNER&check_stock=true&member_ids=999');
      assert.equal(res.status, 400);
      return menu('meal_slot=DINNER');
    })();
    const anaya = family.members.find((member: any) => member.name === 'Anaya');
    const small = (await menu(`meal_slot=DINNER&check_stock=true&member_ids=${anaya.id}`)).body;
    const smallBhurji = small.singles.find((option: any) => option.dishes[0].name === 'Paneer Bhurji');
    assert.equal(smallBhurji.availability.can_cook, true);
    assert.equal(small.total_servings, 0.4);
  });
});

test('menu: combos pair a main with a side and merge their ingredients', async () => {
  await withFreshApp(async (menu) => {
    const lunch = (await menu('meal_slot=LUNCH&check_stock=true')).body;
    assert.ok(lunch.combos.length > 0 && lunch.combos.length <= 6);
    for (const combo of lunch.combos) {
      assert.equal(combo.kind, 'COMBO');
      assert.deepEqual(combo.dishes.map((dish: any) => dish.is_side), [false, true]);
    }
    // In full meals, sides rank after mains as singles
    const sideFlags = lunch.singles.filter((option: any) => option.availability.can_cook).map((option: any) => option.dishes[0].is_side);
    assert.deepEqual(sideFlags, [...sideFlags].sort());

    // Merged totals equal the sum of the two dishes' own totals
    const combo = lunch.combos[0];
    const single = (name: string) => lunch.singles.find((option: any) => option.dishes[0].name === name);
    const expected = new Map<string, number>();
    for (const dish of combo.dishes) {
      for (const line of single(dish.name).ingredients) {
        expected.set(line.name, Math.round(((expected.get(line.name) ?? 0) + line.required_quantity) * 1e4) / 1e4);
      }
    }
    assert.deepEqual(new Map(combo.ingredients.map((line: any) => [line.name, line.required_quantity])), expected);
    for (const line of combo.ingredients) {
      const sum = line.member_quantities.reduce((total: number, quantity: number) => total + quantity, 0);
      assert.ok(Math.abs(sum - line.required_quantity) < 1e-3, line.name);
    }

    // Breakfast sides come from the "3 or fewer ingredients" rule (chai, smoothie)
    const breakfast = (await menu('meal_slot=BF')).body;
    assert.ok(breakfast.combos.length > 0);
    assert.ok(breakfast.combos.every((option: any) => ['Masala Chai', 'Banana Almond Smoothie'].includes(option.dishes[1].name)));

    // A keto request never gets a non-keto side
    const keto = (await menu('meal_slot=LUNCH&tags=KETO')).body;
    assert.deepEqual(keto.combos, []);
  });
});
