import { useState } from 'react';
import { api } from '../api';
import { FamilyMemberForm } from '../components/FamilyMemberForm';
import { Status } from '../components/Status';
import type { AgeGroup, FamilyMember } from '../types';
import { useAsync } from '../useAsync';

function ageRange(group: AgeGroup): string {
  if (group.max_age === null) return `${group.min_age}+`;
  if (group.min_age === 0) return `Under ${group.max_age + 1}`;
  return `${group.min_age}–${group.max_age}`;
}

export function FamilyPage() {
  const members = useAsync(api.familyMembers, []);
  const ageGroups = useAsync(api.ageGroups, []);

  // null: form closed. 'new': adding. A member: editing them.
  const [editing, setEditing] = useState<FamilyMember | 'new' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const totalServings = members.data?.reduce((sum, member) => sum + member.portion_multiplier, 0) ?? 0;

  async function remove(member: FamilyMember) {
    if (!window.confirm(`Remove ${member.name} from the family?`)) return;
    try {
      await api.deleteFamilyMember(member.id);
      setActionError(null);
      setNotice(`${member.name} removed.`);
      members.reload();
    } catch (err) {
      setNotice(null);
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <section>
      <div className="catalog-toolbar">
        <p className="summary grow-text">
          {members.data &&
            (members.data.length === 0
              ? 'No family members yet.'
              : `${members.data.length} members · one family meal is ${Math.round(totalServings * 100) / 100} adult servings`)}
        </p>
        <button className="button primary" onClick={() => setEditing('new')} disabled={!ageGroups.data}>
          + Add member
        </button>
      </div>

      <Status
        loading={members.loading || ageGroups.loading}
        error={members.error ?? ageGroups.error ?? actionError}
        hasData={members.data !== null}
      />
      <p className="summary notice" role="status">
        {notice}
      </p>

      <div className="family-layout">
        {members.data && members.data.length > 0 && (
          <div className="card table-card">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th className="num">Age</th>
                  <th>Age group</th>
                  <th className="num">Portion</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {members.data.map((member) => (
                  <tr key={member.id}>
                    <td className="ingredient-name">{member.name}</td>
                    <td className="num">{member.age}</td>
                    <td>{member.age_group_label}</td>
                    <td className="num">
                      ×{member.portion_multiplier}
                      {member.portion_multiplier_override !== null && (
                        <span className="badge status-LOW" title={`Age rule would give ×${member.default_portion_multiplier}`}>
                          Manual
                        </span>
                      )}
                    </td>
                    <td>
                      <div className="row-actions">
                        <button className="button" onClick={() => setEditing(member)} aria-label={`Edit ${member.name}`}>
                          Edit
                        </button>
                        <button className="button danger" onClick={() => remove(member)} aria-label={`Remove ${member.name}`}>
                          Remove
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {ageGroups.data && (
          <div className="card table-card rules-card">
            <h2>Portion rules by age</h2>
            <table>
              <thead>
                <tr>
                  <th>Age</th>
                  <th>Group</th>
                  <th className="num">Portion</th>
                </tr>
              </thead>
              <tbody>
                {ageGroups.data.map((group) => (
                  <tr key={group.key}>
                    <td>{ageRange(group)}</td>
                    <td>{group.label}</td>
                    <td className="num">×{group.portion_multiplier}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="hint">
              Every recipe quantity is multiplied by each member's portion. A manual override replaces the age rule for that member.
            </p>
          </div>
        )}
      </div>

      {editing !== null && ageGroups.data && (
        <FamilyMemberForm
          key={editing === 'new' ? 'new' : editing.id}
          member={editing === 'new' ? undefined : editing}
          ageGroups={ageGroups.data}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setNotice(`${saved.name} ${editing === 'new' ? 'added' : 'updated'}: portion ×${saved.portion_multiplier}.`);
            setActionError(null);
            setEditing(null);
            members.reload();
          }}
        />
      )}
    </section>
  );
}
