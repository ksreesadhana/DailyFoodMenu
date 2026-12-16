import { type FormEvent, useState } from 'react';
import { api } from '../api';
import { Status } from '../components/Status';
import { quantity } from '../format';
import type { ReplenishmentEntry, ReplenishmentStatus } from '../types';
import { useAsync } from '../useAsync';

const DEFAULT_THRESHOLD_RATIO = 0.15;

const dateFormat: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' };

interface ReplenishmentPageProps {
  /** Called after any change, so the tab's pending count stays current. */
  onChanged: () => void;
}

export function ReplenishmentPage({ onChanged }: ReplenishmentPageProps) {
  const entries = useAsync(api.replenishment, []);
  const [filter, setFilter] = useState<ReplenishmentStatus | undefined>();
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  /** Runs a change, then reloads the list and reports what happened. */
  async function perform(action: () => Promise<string>) {
    try {
      setNotice(await action());
      setActionError(null);
      entries.reload();
      onChanged();
    } catch (err) {
      setNotice(null);
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }

  const setStatus = (entry: ReplenishmentEntry, status: ReplenishmentStatus) =>
    perform(async () => {
      await api.setReplenishmentStatus(entry.id, status);
      return status === 'ADDED' ? `${entry.ingredient_name} added to the shopping list.` : `${entry.ingredient_name} moved back to pending.`;
    });

  const restock = (entry: ReplenishmentEntry, addQuantity?: number) =>
    perform(async () => {
      const updated = await api.restock(entry.ingredient_id, addQuantity);
      const stock = quantity(updated.available_quantity, updated.unit);
      return updated.needs_reorder
        ? `${updated.name} topped up to ${stock}, but that is still below its low-stock mark.`
        : `${updated.name} restocked: ${stock} in stock. Removed from the list.`;
    });

  const all = entries.data ?? [];
  const pending = all.filter((entry) => entry.status === 'PENDING');
  const visible = all.filter((entry) => !filter || entry.status === filter);

  const addAllToShoppingList = () =>
    perform(async () => {
      await Promise.all(pending.map((entry) => api.setReplenishmentStatus(entry.id, 'ADDED')));
      return `${pending.length} ingredients added to the shopping list.`;
    });

  return (
    <section>
      <div className="page-head">
        <div>
          <h2>Low-stock replenishment (85%+ used)</h2>
          <p className="summary">
            Ingredients land here automatically once 85% or more of their stock has been used, or their own reorder level where one is
            set. Restocking an ingredient clears it from the list.
          </p>
        </div>
        {pending.length > 1 && (
          <button className="button primary" onClick={addAllToShoppingList}>
            Add all {pending.length} to shopping list
          </button>
        )}
      </div>

      <div className="filters">
        <div className="filter-group" role="group" aria-label="Status">
          <span className="filter-label">Show</span>
          <button className={filter === undefined ? 'chip active' : 'chip'} aria-pressed={filter === undefined} onClick={() => setFilter(undefined)}>
            All {all.length}
          </button>
          <button className={filter === 'PENDING' ? 'chip active' : 'chip'} aria-pressed={filter === 'PENDING'} onClick={() => setFilter('PENDING')}>
            To buy {pending.length}
          </button>
          <button className={filter === 'ADDED' ? 'chip active' : 'chip'} aria-pressed={filter === 'ADDED'} onClick={() => setFilter('ADDED')}>
            On shopping list {all.length - pending.length}
          </button>
        </div>
      </div>

      <Status loading={entries.loading} error={entries.error ?? actionError} hasData={entries.data !== null} />
      <p className="summary notice" role="status">
        {notice}
      </p>

      {entries.data && visible.length === 0 && (
        <p className="status">{all.length === 0 ? 'Nothing needs restocking right now.' : 'Nothing in this view.'}</p>
      )}

      {visible.length > 0 && (
        <div className="card table-card">
          <table className="pantry-table replenishment-table">
            <thead>
              <tr>
                <th>Ingredient</th>
                <th className="num">Consumed</th>
                <th className="num">Remaining</th>
                <th>Level</th>
                <th>Shopping list</th>
                <th>Restock</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((entry) => (
                <ReplenishmentRow
                  key={entry.id}
                  entry={entry}
                  onSetStatus={(status) => setStatus(entry, status)}
                  onTopUp={(amount) => restock(entry, amount)}
                  onRefill={() => restock(entry)}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

interface ReplenishmentRowProps {
  entry: ReplenishmentEntry;
  onSetStatus: (status: ReplenishmentStatus) => void;
  onTopUp: (amount: number) => void;
  onRefill: () => void;
}

function ReplenishmentRow({ entry, onSetStatus, onTopUp, onRefill }: ReplenishmentRowProps) {
  const [topUpDraft, setTopUpDraft] = useState('');
  const amount = Number(topUpDraft);
  const canTopUp = topUpDraft.trim() !== '' && Number.isFinite(amount) && amount > 0;
  const outOfStock = entry.available_quantity === 0;
  const customThreshold = Math.abs(entry.reorder_threshold_ratio - DEFAULT_THRESHOLD_RATIO) > 1e-9;

  function submitTopUp(event: FormEvent) {
    event.preventDefault();
    if (!canTopUp) return;
    onTopUp(amount);
    setTopUpDraft('');
  }

  return (
    <tr>
      <td>
        <div className="ingredient-name">
          {entry.ingredient_name}
          {outOfStock && <span className="badge status-OUT_OF_STOCK">Out of stock</span>}
        </div>
        <div className="hint">
          Flagged {new Date(entry.triggered_at).toLocaleString(undefined, dateFormat)}
          {customThreshold && ` · reorder level ${Math.round((1 - entry.reorder_threshold_ratio) * 100)}% used`}
        </div>
      </td>
      <td className="num">
        <div className="total">{quantity(entry.consumed_quantity, entry.unit)}</div>
        <div className="hint">{entry.percent_consumed}% used</div>
      </td>
      <td className="num">
        <div className="total">{quantity(entry.available_quantity, entry.unit)}</div>
        <div className="hint">
          {entry.percent_remaining}% of {quantity(entry.initial_quantity, entry.unit)}
        </div>
      </td>
      <td>
        <div
          className={`meter status-${outOfStock ? 'OUT_OF_STOCK' : 'REORDER'}`}
          role="meter"
          aria-label={`${entry.ingredient_name} remaining`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={entry.percent_remaining}
          aria-valuetext={`${entry.percent_remaining}% remaining, ${entry.percent_consumed}% consumed`}
        >
          <div className="meter-fill" style={{ width: `${entry.percent_remaining}%` }} />
          <div className="meter-threshold" style={{ left: `${entry.reorder_threshold_ratio * 100}%` }} />
        </div>
      </td>
      <td>
        {entry.status === 'PENDING' ? (
          <button className="button" onClick={() => onSetStatus('ADDED')} aria-label={`Add ${entry.ingredient_name} to shopping list`}>
            Add to shopping list
          </button>
        ) : (
          <div className="restock">
            <span className="badge status-IN_STOCK">On shopping list</span>
            <button className="link" onClick={() => onSetStatus('PENDING')} aria-label={`Take ${entry.ingredient_name} off the shopping list`}>
              Undo
            </button>
          </div>
        )}
      </td>
      <td>
        <div className="restock">
          <button
            className="button"
            onClick={onRefill}
            aria-label={`Restock ${entry.ingredient_name} to ${quantity(entry.initial_quantity, entry.unit)}`}
          >
            Restock to {quantity(entry.initial_quantity, entry.unit)}
          </button>
          <form onSubmit={submitTopUp} className="inline-form">
            <input
              type="number"
              min={0}
              step="any"
              placeholder={`+ ${entry.unit}`}
              aria-label={`Amount of ${entry.ingredient_name} to add`}
              value={topUpDraft}
              onChange={(event) => setTopUpDraft(event.target.value)}
            />
            <button type="submit" className="button" disabled={!canTopUp} aria-label={`Top up ${entry.ingredient_name}`}>
              Add
            </button>
          </form>
        </div>
      </td>
    </tr>
  );
}
