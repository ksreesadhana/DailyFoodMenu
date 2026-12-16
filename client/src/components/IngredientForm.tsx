import { type FormEvent, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { Ingredient, Unit } from '../types';

const UNIT_LABELS: Record<Unit, string> = {
  g: 'Grams (g)',
  ml: 'Millilitres (ml)',
  pcs: 'Pieces (pcs)',
};

const DEFAULT_REORDER_PERCENT = '15';

interface IngredientFormProps {
  onSaved: (ingredient: Ingredient) => void;
  onClose: () => void;
}

/** Modal for adding a pantry ingredient. Rendered only while open. */
export function IngredientForm({ onSaved, onClose }: IngredientFormProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  const [unit, setUnit] = useState<Unit>('g');
  const [quantity, setQuantity] = useState('');
  const [reorderPercent, setReorderPercent] = useState(DEFAULT_REORDER_PERCENT);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const initial = Number(quantity);
    const percent = Number(reorderPercent);
    if (!name.trim()) return setError('Enter an ingredient name.');
    if (quantity.trim() === '' || !Number.isFinite(initial) || initial <= 0) {
      return setError('Enter the quantity you have, greater than zero.');
    }
    if (!Number.isFinite(percent) || percent <= 0 || percent >= 100) {
      return setError('The reorder level must be between 1 and 99 percent.');
    }

    setSaving(true);
    try {
      onSaved(
        await api.createIngredient({
          name: name.trim(),
          unit,
          initial_quantity: initial,
          reorder_threshold_ratio: percent / 100,
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  }

  return (
    // The dialog's own cancel event covers the Escape key
    <dialog ref={dialog} className="modal" aria-labelledby="ingredient-form-title" onCancel={onClose}>
      <form className="modal-form" onSubmit={submit} onChange={() => setError(null)} noValidate>
        <h2 id="ingredient-form-title">Add an ingredient</h2>

        <label className="field">
          <span className="field-label">Name</span>
          <input type="text" value={name} maxLength={60} autoFocus onChange={(event) => setName(event.target.value)} />
        </label>

        <div className="field-row">
          <label className="field grow">
            <span className="field-label">Unit</span>
            <select value={unit} onChange={(event) => setUnit(event.target.value as Unit)}>
              {(Object.keys(UNIT_LABELS) as Unit[]).map((value) => (
                <option key={value} value={value}>
                  {UNIT_LABELS[value]}
                </option>
              ))}
            </select>
          </label>
          <label className="field grow">
            <span className="field-label">Quantity in stock ({unit})</span>
            <input type="number" min={0} step="any" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
          </label>
        </div>
        <p className="hint">This becomes both the initial and the available quantity, so the ingredient starts at 0% consumed.</p>

        <label className="field">
          <span className="field-label">Flag for reorder when this much is left (%)</span>
          <input type="number" min={1} max={99} step={1} value={reorderPercent} onChange={(event) => setReorderPercent(event.target.value)} />
        </label>

        {error && (
          <p className="status error" role="alert">
            {error}
          </p>
        )}

        <div className="form-actions">
          <button type="submit" className="button primary" disabled={saving}>
            {saving ? 'Saving…' : 'Add ingredient'}
          </button>
          <button type="button" className="button" onClick={onClose} disabled={saving}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
}
