import { type FormEvent, useState } from 'react';
import { api } from '../api';
import { IngredientForm } from '../components/IngredientForm';
import { Status } from '../components/Status';
import { quantity } from '../format';
import type { Ingredient, StockStatus } from '../types';
import { useAsync } from '../useAsync';

const STATUS_LABELS: Record<StockStatus, string> = {
  OUT_OF_STOCK: 'Out of stock',
  REORDER: 'Reorder',
  LOW: 'Running low',
  IN_STOCK: 'In stock',
};

// Most urgent first; also the order of the filter chips
const STATUS_ORDER: StockStatus[] = ['OUT_OF_STOCK', 'REORDER', 'LOW', 'IN_STOCK'];

export function PantryPage() {
  const ingredients = useAsync(api.ingredients, []);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StockStatus | undefined>();
  const [adding, setAdding] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  /** Runs a stock change, then reloads the table and reports what happened. */
  async function perform(action: () => Promise<string>) {
    try {
      setNotice(await action());
      setActionError(null);
      ingredients.reload();
    } catch (err) {
      setNotice(null);
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }

  const describe = (item: Ingredient) => quantity(item.available_quantity, item.unit);

  const setAvailable = (item: Ingredient, value: number) =>
    perform(async () => {
      const updated = await api.setAvailable(item.id, value);
      return `${updated.name}: ${describe(updated)} available, ${updated.percent_consumed}% consumed.`;
    });

  const restock = (item: Ingredient, addQuantity?: number) =>
    perform(async () => {
      const updated = await api.restock(item.id, addQuantity);
      const how = addQuantity === undefined ? 'refilled' : `topped up by ${quantity(addQuantity, item.unit)}`;
      return `${updated.name} ${how}: ${describe(updated)} in stock, consumption reset to 0%.`;
    });

  const remove = (item: Ingredient) => {
    if (!window.confirm(`Delete "${item.name}" from the pantry? This cannot be undone.`)) return;
    return perform(async () => {
      await api.deleteIngredient(item.id);
      return `${item.name} deleted.`;
    });
  };

  const all = ingredients.data ?? [];
  const counts = Object.fromEntries(STATUS_ORDER.map((status) => [status, all.filter((item) => item.stock_status === status).length]));
  const visible = all.filter(
    (item) =>
      (!statusFilter || item.stock_status === statusFilter) && item.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <section>
      <div className="catalog-toolbar">
        <input
          type="search"
          className="search"
          placeholder="Search ingredients"
          aria-label="Search ingredients"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <button className="button primary" onClick={() => setAdding(true)}>
          + Add ingredient
        </button>
      </div>

      <div className="filters">
        <div className="filter-group" role="group" aria-label="Status">
          <span className="filter-label">Status</span>
          <button
            className={statusFilter === undefined ? 'chip active' : 'chip'}
            aria-pressed={statusFilter === undefined}
            onClick={() => setStatusFilter(undefined)}
          >
            All {all.length}
          </button>
          {STATUS_ORDER.map((status) => (
            <button
              key={status}
              className={statusFilter === status ? 'chip active' : 'chip'}
              aria-pressed={statusFilter === status}
              onClick={() => setStatusFilter(status)}
            >
              {STATUS_LABELS[status]} {counts[status]}
            </button>
          ))}
        </div>
      </div>

      <Status loading={ingredients.loading} error={ingredients.error ?? actionError} hasData={ingredients.data !== null} />
      <p className="summary notice" role="status">
        {notice}
      </p>

      {ingredients.data && visible.length === 0 && (
        <p className="status">{all.length === 0 ? 'The pantry is empty. Add your first ingredient.' : 'No ingredients match.'}</p>
      )}

      {visible.length > 0 && (
        <div className="card table-card">
          <table className="pantry-table">
            <thead>
              <tr>
                <th>Ingredient</th>
                <th>Status</th>
                <th>Remaining vs consumed</th>
                <th className="num">Available</th>
                <th className="num">Initial</th>
                <th>Restock</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((item) => (
                <PantryRow
                  key={item.id}
                  item={item}
                  onSetAvailable={(value) => setAvailable(item, value)}
                  onTopUp={(amount) => restock(item, amount)}
                  onRefill={() => restock(item)}
                  onDelete={() => remove(item)}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {adding && (
        <IngredientForm
          onClose={() => setAdding(false)}
          onSaved={(created) => {
            setAdding(false);
            setActionError(null);
            setNotice(`${created.name} added with ${describe(created)}.`);
            ingredients.reload();
          }}
        />
      )}
    </section>
  );
}

interface PantryRowProps {
  item: Ingredient;
  onSetAvailable: (value: number) => void;
  onTopUp: (amount: number) => void;
  onRefill: () => void;
  onDelete: () => void;
}

function PantryRow({ item, onSetAvailable, onTopUp, onRefill, onDelete }: PantryRowProps) {
  const [availableDraft, setAvailableDraft] = useState<string | null>(null);
  const [topUpDraft, setTopUpDraft] = useState('');
  const topUpAmount = Number(topUpDraft);
  const canTopUp = topUpDraft.trim() !== '' && Number.isFinite(topUpAmount) && topUpAmount > 0;

  function submitAvailable(event: FormEvent) {
    event.preventDefault();
    const value = Number(availableDraft);
    if (availableDraft !== null && availableDraft.trim() !== '' && Number.isFinite(value) && value !== item.available_quantity) {
      onSetAvailable(value);
    }
    setAvailableDraft(null);
  }

  function submitTopUp(event: FormEvent) {
    event.preventDefault();
    if (!canTopUp) return;
    onTopUp(topUpAmount);
    setTopUpDraft('');
  }

  return (
    <tr>
      <td className="ingredient-name">{item.name}</td>
      <td>
        <span className={`badge status-${item.stock_status}`}>{STATUS_LABELS[item.stock_status]}</span>
      </td>
      <td>
        <div
          className={`meter status-${item.stock_status}`}
          role="meter"
          aria-label={`${item.name} remaining`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={item.percent_remaining}
          aria-valuetext={`${item.percent_remaining}% remaining, ${item.percent_consumed}% consumed`}
        >
          <div className="meter-fill" style={{ width: `${item.percent_remaining}%` }} />
          <div
            className="meter-threshold"
            style={{ left: `${item.reorder_threshold_ratio * 100}%` }}
            title={`Reorder at ${quantity(item.initial_quantity * item.reorder_threshold_ratio, item.unit)}`}
          />
        </div>
        <div className="meter-caption">
          <span>{item.percent_remaining}% left</span>
          <span>{item.percent_consumed}% used</span>
        </div>
      </td>
      <td className="num">
        <form onSubmit={submitAvailable} className="inline-form">
          <input
            type="number"
            min={0}
            max={item.initial_quantity}
            step="any"
            aria-label={`${item.name} available quantity`}
            value={availableDraft ?? item.available_quantity}
            onChange={(event) => setAvailableDraft(event.target.value)}
            onBlur={submitAvailable}
          />
          <span className="unit">{item.unit}</span>
        </form>
      </td>
      <td className="num">{quantity(item.initial_quantity, item.unit)}</td>
      <td>
        <div className="restock">
          <form onSubmit={submitTopUp} className="inline-form">
            <input
              type="number"
              min={0}
              step="any"
              placeholder={`+ ${item.unit}`}
              aria-label={`Amount of ${item.name} to add`}
              value={topUpDraft}
              onChange={(event) => setTopUpDraft(event.target.value)}
            />
            <button type="submit" className="button" disabled={!canTopUp} aria-label={`Top up ${item.name}`}>
              Top up
            </button>
          </form>
          <button
            className="button"
            onClick={onRefill}
            disabled={item.available_quantity >= item.initial_quantity}
            aria-label={`Refill ${item.name} to ${quantity(item.initial_quantity, item.unit)}`}
            title={`Back up to ${quantity(item.initial_quantity, item.unit)}`}
          >
            Refill
          </button>
        </div>
      </td>
      <td className="num">
        <button className="button danger" onClick={onDelete} aria-label={`Delete ${item.name}`}>
          Delete
        </button>
      </td>
    </tr>
  );
}
