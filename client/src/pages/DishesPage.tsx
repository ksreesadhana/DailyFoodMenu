import { useMemo, useState } from 'react';
import { api } from '../api';
import { DishForm } from '../components/DishForm';
import { Status } from '../components/Status';
import { DIET_TYPE_LABELS, MEAL_SLOT_LABELS, quantity, tagLabel } from '../format';
import type { DietType, Dish, MealSlot } from '../types';
import { useAsync } from '../useAsync';

const MEAL_SLOTS = Object.keys(MEAL_SLOT_LABELS) as MealSlot[];
const DIET_TYPES = Object.keys(DIET_TYPE_LABELS) as DietType[];

/** True when every word of the search appears in the dish's name, tags or ingredients. */
function matchesSearch(dish: Dish, search: string): boolean {
  const haystack = [dish.name, ...dish.tags.map(tagLabel), ...dish.ingredients.map((line) => line.name)].join(' ').toLowerCase();
  return search
    .toLowerCase()
    .split(/\s+/)
    .every((word) => haystack.includes(word));
}

export function DishesPage() {
  const dishes = useAsync(api.dishes, []);
  const pantry = useAsync(api.ingredients, []);

  const [search, setSearch] = useState('');
  const [mealSlot, setMealSlot] = useState<MealSlot | undefined>();
  const [dietType, setDietType] = useState<DietType | undefined>();
  const [tag, setTag] = useState('');

  // null: form closed. 'new': adding. A dish: editing it.
  const [editing, setEditing] = useState<Dish | 'new' | null>(null);
  const [openDishId, setOpenDishId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const allTags = useMemo(() => [...new Set(dishes.data?.flatMap((dish) => dish.tags) ?? [])].sort(), [dishes.data]);

  const visible = dishes.data?.filter(
    (dish) =>
      (!mealSlot || dish.meal_slots.includes(mealSlot)) &&
      (!dietType || dish.diet_type === dietType) &&
      (!tag || dish.tags.includes(tag)) &&
      matchesSearch(dish, search.trim()),
  );
  const filtered = Boolean(search.trim() || mealSlot || dietType || tag);

  function clearFilters() {
    setSearch('');
    setMealSlot(undefined);
    setDietType(undefined);
    setTag('');
  }

  function onSaved() {
    setEditing(null);
    setOpenDishId(null);
    dishes.reload();
  }

  async function remove(dish: Dish) {
    if (!window.confirm(`Delete "${dish.name}" and its recipe? This cannot be undone.`)) return;
    try {
      await api.deleteDish(dish.id);
      setActionError(null);
      if (editing !== 'new' && editing?.id === dish.id) setEditing(null);
      dishes.reload();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <section>
      {editing !== null && pantry.data ? (
        <DishForm
          key={editing === 'new' ? 'new' : editing.id}
          dish={editing === 'new' ? undefined : editing}
          pantry={pantry.data}
          knownTags={allTags}
          onSaved={onSaved}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <div className="catalog-toolbar">
          <input
            type="search"
            className="search"
            placeholder="Search dishes, tags or ingredients"
            aria-label="Search dishes"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <button className="button primary" onClick={() => setEditing('new')} disabled={!pantry.data}>
            + Add dish
          </button>
        </div>
      )}

      <div className="filters">
        <FilterGroup label="Meal" options={MEAL_SLOTS} labels={MEAL_SLOT_LABELS} value={mealSlot} onChange={setMealSlot} />
        <FilterGroup label="Diet" options={DIET_TYPES} labels={DIET_TYPE_LABELS} value={dietType} onChange={setDietType} />
        <div className="filter-group">
          <label className="filter-label" htmlFor="tag-filter">
            Tag
          </label>
          <select id="tag-filter" value={tag} onChange={(event) => setTag(event.target.value)}>
            <option value="">Any tag</option>
            {allTags.map((item) => (
              <option key={item} value={item}>
                {tagLabel(item)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <Status loading={dishes.loading || pantry.loading} error={dishes.error ?? pantry.error ?? actionError} hasData={dishes.data !== null} />

      {visible && (
        <p className="summary">
          {filtered ? `${visible.length} of ${dishes.data!.length} dishes` : `${visible.length} dishes`}
          {filtered && (
            <>
              {' · '}
              <button className="link" onClick={clearFilters}>
                Clear filters
              </button>
            </>
          )}
        </p>
      )}
      {dishes.data?.length === 0 && <p className="status">No dishes yet. Add your first one.</p>}

      <ul className="dish-grid">
        {visible?.map((dish) => (
          <DishCard
            key={dish.id}
            dish={dish}
            open={dish.id === openDishId}
            onToggle={() => setOpenDishId(dish.id === openDishId ? null : dish.id)}
            onEdit={() => {
              setEditing(dish);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onDelete={() => remove(dish)}
          />
        ))}
      </ul>
    </section>
  );
}

interface FilterGroupProps<T extends string> {
  label: string;
  options: T[];
  labels: Record<T, string>;
  value: T | undefined;
  onChange: (value: T | undefined) => void;
}

function FilterGroup<T extends string>({ label, options, labels, value, onChange }: FilterGroupProps<T>) {
  return (
    <div className="filter-group" role="group" aria-label={label}>
      <span className="filter-label">{label}</span>
      <button className={value === undefined ? 'chip active' : 'chip'} aria-pressed={value === undefined} onClick={() => onChange(undefined)}>
        All
      </button>
      {options.map((option) => (
        <button
          key={option}
          className={value === option ? 'chip active' : 'chip'}
          aria-pressed={value === option}
          onClick={() => onChange(option)}
        >
          {labels[option]}
        </button>
      ))}
    </div>
  );
}

interface DishCardProps {
  dish: Dish;
  open: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

function DishCard({ dish, open, onToggle, onEdit, onDelete }: DishCardProps) {
  return (
    <li className={open ? 'card dish open' : 'card dish'}>
      <div className="dish-body">
        <h3 className="dish-name">{dish.name}</h3>
        <div className="tag-row">
          {MEAL_SLOTS.filter((slot) => dish.meal_slots.includes(slot)).map((slot) => (
            <span key={slot} className={`tag slot slot-${slot}`}>
              {MEAL_SLOT_LABELS[slot]}
            </span>
          ))}
          <span className={dish.diet_type === 'HEALTH_CONSCIOUS' ? 'tag diet' : 'tag outline'}>{DIET_TYPE_LABELS[dish.diet_type]}</span>
        </div>
        {dish.tags.length > 0 && (
          <div className="tag-row">
            {dish.tags.map((tag) => (
              <span key={tag} className="tag">
                {tagLabel(tag)}
              </span>
            ))}
          </div>
        )}
        <p className="dish-ingredients">
          <span className="hint">Needs (per serving, recipe serves {dish.base_servings}): </span>
          {dish.ingredients.map((line) => `${line.name} ${quantity(line.quantity_per_serving, line.unit)}`).join(' · ')}
        </p>
      </div>
      <div className="dish-actions">
        <button className="button" aria-expanded={open} onClick={onToggle}>
          {open ? 'Hide family quantities' : 'Family quantities'}
        </button>
        <button className="button" onClick={onEdit} aria-label={`Edit ${dish.name}`}>
          Edit
        </button>
        <button className="button danger" onClick={onDelete} aria-label={`Delete ${dish.name}`}>
          Delete
        </button>
      </div>
      {open && <DishRecipe dishId={dish.id} />}
    </li>
  );
}

function DishRecipe({ dishId }: { dishId: number }) {
  const detail = useAsync(() => api.scaledIngredients(dishId), [dishId]);

  return (
    <div className="dish-recipe">
      <Status loading={detail.loading} error={detail.error} hasData={detail.data !== null} />
      {detail.data && (
        <table>
          <caption>
            One meal for {detail.data.members.length} family members ({detail.data.total_servings} adult servings)
          </caption>
          <thead>
            <tr>
              <th>Ingredient</th>
              <th className="num">Per serving</th>
              <th className="num">Family meal</th>
              <th className="num">In pantry</th>
            </tr>
          </thead>
          <tbody>
            {detail.data.ingredients.map((item) => (
              <tr key={item.ingredient_id}>
                <td>
                  {item.name}
                  {item.age_scaling_factor !== null && (
                    <span className="hint" title="Multiplier applied for kids and seniors">
                      {' '}
                      ×{item.age_scaling_factor} kids/seniors
                    </span>
                  )}
                </td>
                <td className="num">{quantity(item.quantity_per_serving, item.unit)}</td>
                <td className="num">{quantity(item.required_quantity, item.unit)}</td>
                <td className={item.in_stock ? 'num' : 'num short'}>
                  {quantity(item.available_quantity, item.unit)}
                  {!item.in_stock && ' (short)'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
