import { type FormEvent, type KeyboardEvent, useRef, useState } from 'react';
import { api } from '../api';
import { DIET_TYPE_LABELS, MEAL_SLOT_LABELS, PRESET_TAGS, normalizeTag, tagLabel } from '../format';
import type { DietType, Dish, DishInput, Ingredient, MealSlot } from '../types';

const MEAL_SLOTS = Object.keys(MEAL_SLOT_LABELS) as MealSlot[];
const DIET_TYPES = Object.keys(DIET_TYPE_LABELS) as DietType[];

/** One row of the ingredient mapper. Numbers stay as text while being typed. */
interface RecipeRow {
  key: number;
  ingredientId: number | null;
  quantity: string;
  ageFactor: string;
}

interface DishFormProps {
  /** The dish being edited; omit to add a new one. */
  dish?: Dish;
  pantry: Ingredient[];
  /** Custom tags already used by other dishes, offered as suggestions. */
  knownTags: string[];
  onSaved: (dish: Dish) => void;
  onCancel: () => void;
}

export function DishForm({ dish, pantry, knownTags, onSaved, onCancel }: DishFormProps) {
  const nextKey = useRef(0);
  const newRow = (values?: Partial<RecipeRow>): RecipeRow => ({
    key: nextKey.current++,
    ingredientId: null,
    quantity: '',
    ageFactor: '',
    ...values,
  });

  const [name, setName] = useState(dish?.name ?? '');
  const [baseServings, setBaseServings] = useState(String(dish?.base_servings ?? 4));
  const [mealSlots, setMealSlots] = useState<MealSlot[]>(dish?.meal_slots ?? []);
  const [dietType, setDietType] = useState<DietType>(dish?.diet_type ?? 'REGULAR');
  const [tags, setTags] = useState<string[]>(dish?.tags ?? []);
  const [customTag, setCustomTag] = useState('');
  const [rows, setRows] = useState<RecipeRow[]>(() =>
    dish
      ? dish.ingredients.map((line) =>
          newRow({
            ingredientId: line.ingredient_id,
            quantity: String(line.quantity_per_serving),
            ageFactor: line.age_scaling_factor === null ? '' : String(line.age_scaling_factor),
          }),
        )
      : [newRow()],
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const customTags = tags.filter((tag) => !PRESET_TAGS.includes(tag));
  const tagSuggestions = knownTags.filter((tag) => !PRESET_TAGS.includes(tag) && !tags.includes(tag));
  const unitOf = (ingredientId: number | null) => pantry.find((item) => item.id === ingredientId)?.unit ?? '';

  function toggle<T>(list: T[], value: T): T[] {
    return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
  }

  function addCustomTag() {
    const tag = normalizeTag(customTag);
    if (tag && !tags.includes(tag)) setTags([...tags, tag]);
    setCustomTag('');
  }

  function onCustomTagKeyDown(event: KeyboardEvent) {
    if (event.key === 'Enter') {
      event.preventDefault(); // add the tag instead of submitting the form
      addCustomTag();
    }
  }

  function updateRow(key: number, changes: Partial<RecipeRow>) {
    setRows(rows.map((row) => (row.key === key ? { ...row, ...changes } : row)));
  }

  /** Builds the request body, or returns a message describing what is missing. */
  function buildInput(): DishInput | string {
    if (!name.trim()) return 'Enter a dish name.';
    if (mealSlots.length === 0) return 'Select at least one meal slot.';
    const servings = Number(baseServings);
    if (!Number.isInteger(servings) || servings <= 0) return 'Servings must be a positive whole number.';

    const filled = rows.filter((row) => row.ingredientId !== null || row.quantity.trim() !== '');
    if (filled.length === 0) return 'Add at least one ingredient to the recipe.';

    const ingredients: DishInput['ingredients'] = [];
    for (const row of filled) {
      if (row.ingredientId === null) return 'Choose an ingredient for every recipe row, or remove the row.';
      const ingredientName = pantry.find((item) => item.id === row.ingredientId)?.name ?? 'ingredient';
      const quantity = Number(row.quantity);
      if (row.quantity.trim() === '' || !Number.isFinite(quantity) || quantity <= 0) {
        return `Enter a quantity per serving for ${ingredientName}.`;
      }
      const factor = row.ageFactor.trim() === '' ? null : Number(row.ageFactor);
      if (factor !== null && (!Number.isFinite(factor) || factor <= 0)) {
        return `The kids and seniors multiplier for ${ingredientName} must be a positive number.`;
      }
      ingredients.push({ ingredient_id: row.ingredientId, quantity_per_serving: quantity, age_scaling_factor: factor });
    }

    return { name: name.trim(), meal_slots: mealSlots, diet_type: dietType, tags, base_servings: servings, ingredients };
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const input = buildInput();
    if (typeof input === 'string') {
      setError(input);
      return;
    }
    setSaving(true);
    try {
      onSaved(dish ? await api.updateDish(dish.id, input) : await api.createDish(input));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  }

  return (
    <form className="card dish-form" onSubmit={submit} onChange={() => setError(null)} aria-label={dish ? `Edit ${dish.name}` : 'Add dish'} noValidate>
      <h2>{dish ? `Edit ${dish.name}` : 'Add a dish'}</h2>

      <div className="field-row">
        <label className="field grow">
          <span className="field-label">Dish name</span>
          <input type="text" value={name} maxLength={100} autoFocus onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Recipe serves</span>
          <input type="number" min={1} step={1} value={baseServings} onChange={(event) => setBaseServings(event.target.value)} />
        </label>
      </div>

      <fieldset className="field">
        <legend className="field-label">Meal slots</legend>
        <div className="chip-row">
          {MEAL_SLOTS.map((slot) => (
            <label key={slot} className="chip check">
              <input type="checkbox" checked={mealSlots.includes(slot)} onChange={() => setMealSlots(toggle(mealSlots, slot))} />
              {MEAL_SLOT_LABELS[slot]}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="field">
        <legend className="field-label">Diet type</legend>
        <div className="chip-row">
          {DIET_TYPES.map((type) => (
            <label key={type} className="chip check">
              <input type="radio" name="diet-type" checked={dietType === type} onChange={() => setDietType(type)} />
              {DIET_TYPE_LABELS[type]}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="field">
        <legend className="field-label">Tags</legend>
        <div className="chip-row">
          {PRESET_TAGS.map((tag) => (
            <label key={tag} className="chip check">
              <input type="checkbox" checked={tags.includes(tag)} onChange={() => setTags(toggle(tags, tag))} />
              {tagLabel(tag)}
            </label>
          ))}
          {customTags.map((tag) => (
            <span key={tag} className="chip removable">
              {tagLabel(tag)}
              <button type="button" aria-label={`Remove tag ${tagLabel(tag)}`} onClick={() => setTags(tags.filter((item) => item !== tag))}>
                ×
              </button>
            </span>
          ))}
        </div>
        <div className="custom-tag">
          <input
            type="text"
            list="tag-suggestions"
            placeholder="Custom tag, e.g. Kid friendly"
            aria-label="Custom tag"
            maxLength={40}
            value={customTag}
            onChange={(event) => setCustomTag(event.target.value)}
            onKeyDown={onCustomTagKeyDown}
          />
          <datalist id="tag-suggestions">
            {tagSuggestions.map((tag) => (
              <option key={tag} value={tagLabel(tag)} />
            ))}
          </datalist>
          <button type="button" className="button" onClick={addCustomTag} disabled={!normalizeTag(customTag)}>
            Add tag
          </button>
        </div>
      </fieldset>

      <fieldset className="field">
        <legend className="field-label">Recipe ingredients</legend>
        <p className="hint">
          Quantities are for one adult serving. The kids and seniors multiplier is optional: 0.5 gives them half as much of that
          ingredient.
        </p>
        <div className="recipe-rows">
          <div className="recipe-row recipe-head" aria-hidden="true">
            <span>Ingredient</span>
            <span>Per serving</span>
            <span>Kids/seniors ×</span>
            <span></span>
          </div>
          {rows.map((row, index) => (
            <div key={row.key} className="recipe-row">
              <select
                aria-label={`Ingredient ${index + 1}`}
                value={row.ingredientId ?? ''}
                onChange={(event) => updateRow(row.key, { ingredientId: event.target.value ? Number(event.target.value) : null })}
              >
                <option value="">Select from pantry…</option>
                {pantry
                  .filter((item) => item.id === row.ingredientId || !rows.some((other) => other.ingredientId === item.id))
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} ({item.unit})
                    </option>
                  ))}
              </select>
              <span className="with-unit">
                <input
                  type="number"
                  min={0}
                  step="any"
                  aria-label={`Quantity per serving for ingredient ${index + 1}`}
                  value={row.quantity}
                  onChange={(event) => updateRow(row.key, { quantity: event.target.value })}
                />
                <span className="unit">{unitOf(row.ingredientId)}</span>
              </span>
              <input
                type="number"
                min={0}
                step="any"
                placeholder="1"
                aria-label={`Kids and seniors multiplier for ingredient ${index + 1}`}
                value={row.ageFactor}
                onChange={(event) => updateRow(row.key, { ageFactor: event.target.value })}
              />
              <button
                type="button"
                className="button icon"
                aria-label={`Remove ingredient ${index + 1}`}
                onClick={() => setRows(rows.filter((other) => other.key !== row.key))}
              >
                ×
              </button>
            </div>
          ))}
        </div>
        <button type="button" className="button" onClick={() => setRows([...rows, newRow()])} disabled={rows.length >= pantry.length}>
          + Add ingredient
        </button>
      </fieldset>

      {error && (
        <p className="status error" role="alert">
          {error}
        </p>
      )}

      <div className="form-actions">
        <button type="submit" className="button primary" disabled={saving}>
          {saving ? 'Saving…' : dish ? 'Save changes' : 'Save dish'}
        </button>
        <button type="button" className="button" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  );
}
