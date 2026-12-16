import { type FormEvent, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { AgeGroup, FamilyMember } from '../types';

interface FamilyMemberFormProps {
  /** The member being edited; omit to add a new one. */
  member?: FamilyMember;
  ageGroups: AgeGroup[];
  onSaved: (member: FamilyMember) => void;
  onClose: () => void;
}

const MAX_AGE = 120;
const MAX_PORTION = 5;

/** Modal for adding or editing a family member. Rendered only while open. */
export function FamilyMemberForm({ member, ageGroups, onSaved, onClose }: FamilyMemberFormProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(member?.name ?? '');
  const [age, setAge] = useState(member ? String(member.age) : '');
  const [useOverride, setUseOverride] = useState(member ? member.portion_multiplier_override !== null : false);
  const [override, setOverride] = useState(member?.portion_multiplier_override?.toString() ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const ageNumber = age.trim() === '' ? NaN : Number(age);
  const ageValid = Number.isInteger(ageNumber) && ageNumber >= 0 && ageNumber <= MAX_AGE;
  // The rule that applies to the age typed so far, shown live next to the option
  const group = ageValid ? ageGroups.find((item) => item.max_age === null || ageNumber <= item.max_age) : undefined;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError('Enter a name.');
    if (!ageValid) return setError(`Enter an age as a whole number from 0 to ${MAX_AGE}.`);
    const multiplier = useOverride ? Number(override) : null;
    if (multiplier !== null && (override.trim() === '' || !(multiplier > 0 && multiplier <= MAX_PORTION))) {
      return setError(`Enter a portion multiplier greater than 0 and at most ${MAX_PORTION}.`);
    }

    const input = { name: name.trim(), age: ageNumber, portion_multiplier: multiplier };
    setSaving(true);
    try {
      onSaved(member ? await api.updateFamilyMember(member.id, input) : await api.createFamilyMember(input));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  }

  return (
    // The dialog's own cancel event covers the Escape key
    <dialog ref={dialog} className="modal" aria-labelledby="member-form-title" onCancel={onClose}>
      <form className="modal-form" onSubmit={submit} onChange={() => setError(null)} noValidate>
        <h2 id="member-form-title">{member ? `Edit ${member.name}` : 'Add a family member'}</h2>

        <div className="field-row">
          <label className="field grow">
            <span className="field-label">Name</span>
            <input type="text" value={name} maxLength={60} autoFocus onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">Age</span>
            <input type="number" min={0} max={MAX_AGE} step={1} value={age} onChange={(event) => setAge(event.target.value)} />
          </label>
        </div>

        <fieldset className="field">
          <legend className="field-label">Portion size</legend>
          <label className="option">
            <input type="radio" name="portion-mode" checked={!useOverride} onChange={() => setUseOverride(false)} />
            <span>
              By age
              <span className="hint">{group ? ` · ${group.label}, ×${group.portion_multiplier}` : ' · enter an age to see the rule'}</span>
            </span>
          </label>
          <label className="option">
            <input type="radio" name="portion-mode" checked={useOverride} onChange={() => setUseOverride(true)} />
            <span>Manual override</span>
            <input
              type="number"
              min={0}
              max={MAX_PORTION}
              step={0.05}
              placeholder={group ? String(group.portion_multiplier) : '1'}
              aria-label="Manual portion multiplier"
              value={override}
              disabled={!useOverride}
              onChange={(event) => setOverride(event.target.value)}
            />
          </label>
          <p className="hint">1.0 is a standard adult serving. An override stays in place whatever the member's age.</p>
        </fieldset>

        {error && (
          <p className="status error" role="alert">
            {error}
          </p>
        )}

        <div className="form-actions">
          <button type="submit" className="button primary" disabled={saving}>
            {saving ? 'Saving…' : member ? 'Save changes' : 'Add member'}
          </button>
          <button type="button" className="button" onClick={onClose} disabled={saving}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
}
