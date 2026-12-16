import { Router } from 'express';
import { type Db, all, get, run } from '../db/connection.ts';
import { ageGroupFor, effectivePortionMultiplier } from '../domain/portions.ts';
import { HttpError, parseId } from '../http.ts';

export interface FamilyMemberRow {
  id: number;
  name: string;
  age: number;
  portion_multiplier: number | null;
}

interface FamilyMemberInput {
  name: string;
  age: number;
  portion_multiplier: number | null;
}

const MAX_NAME_LENGTH = 60;
const MAX_AGE = 120;
const MAX_PORTION_MULTIPLIER = 5;

function toFamilyMember(row: FamilyMemberRow) {
  const group = ageGroupFor(row.age);
  return {
    id: row.id,
    name: row.name,
    age: row.age,
    age_group: group.key,
    age_group_label: group.label,
    /** What the age rule gives this member */
    default_portion_multiplier: group.portionMultiplier,
    /** The manual override, or null when the age rule is in use */
    portion_multiplier_override: row.portion_multiplier,
    /** The value calculations actually use */
    portion_multiplier: effectivePortionMultiplier(row.age, row.portion_multiplier),
  };
}

function parseInput(body: unknown): FamilyMemberInput {
  const input = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;

  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > MAX_NAME_LENGTH) {
    throw new HttpError(400, `name is required (at most ${MAX_NAME_LENGTH} characters)`);
  }
  const age = input.age;
  if (typeof age !== 'number' || !Number.isInteger(age) || age < 0 || age > MAX_AGE) {
    throw new HttpError(400, `age must be a whole number from 0 to ${MAX_AGE}`);
  }
  const multiplier = input.portion_multiplier ?? null;
  if (
    multiplier !== null &&
    (typeof multiplier !== 'number' || !(multiplier > 0 && multiplier <= MAX_PORTION_MULTIPLIER))
  ) {
    throw new HttpError(400, `portion_multiplier must be greater than 0 and at most ${MAX_PORTION_MULTIPLIER}, or null to use the age rule`);
  }
  return { name, age, portion_multiplier: multiplier };
}

/**
 * The family members taking part in a meal: everyone, or just those listed in a
 * comma-separated `member_ids` query value.
 */
export function loadMembers(db: Db, memberIds: unknown): FamilyMemberRow[] {
  const members = all<FamilyMemberRow>(db, 'SELECT * FROM family_members ORDER BY age DESC, name');
  if (memberIds === undefined) return members;

  if (typeof memberIds !== 'string') throw new HttpError(400, 'member_ids must be a comma-separated list');
  const ids = memberIds.split(',').filter(Boolean).map(parseId);
  const known = new Set(members.map((member) => member.id));
  const unknown = ids.find((id) => !known.has(id));
  if (unknown !== undefined) throw new HttpError(400, `No family member with id ${unknown}`);
  return members.filter((member) => ids.includes(member.id));
}

export function familyMembersRouter(db: Db): Router {
  const router = Router();

  const findOrThrow = (id: number) => {
    const row = get<FamilyMemberRow>(db, 'SELECT * FROM family_members WHERE id = ?', id);
    if (!row) throw new HttpError(404, 'Family member not found');
    return toFamilyMember(row);
  };

  router.get('/', (_req, res) => {
    res.json(all<FamilyMemberRow>(db, 'SELECT * FROM family_members ORDER BY age DESC, name').map(toFamilyMember));
  });

  // POST /api/family-members { name, age, portion_multiplier? }
  router.post('/', (req, res) => {
    const input = parseInput(req.body);
    const result = run(
      db,
      'INSERT INTO family_members (name, age, portion_multiplier) VALUES (?, ?, ?)',
      input.name,
      input.age,
      input.portion_multiplier,
    );
    res.status(201).json(findOrThrow(Number(result.lastInsertRowid)));
  });

  // PUT /api/family-members/:id { name, age, portion_multiplier? }
  // Omitting portion_multiplier (or sending null) clears any manual override.
  router.put('/:id', (req, res) => {
    const id = parseId(req.params.id);
    const input = parseInput(req.body);
    const result = run(
      db,
      'UPDATE family_members SET name = ?, age = ?, portion_multiplier = ? WHERE id = ?',
      input.name,
      input.age,
      input.portion_multiplier,
      id,
    );
    if (result.changes === 0) throw new HttpError(404, 'Family member not found');
    res.json(findOrThrow(id));
  });

  router.delete('/:id', (req, res) => {
    const id = parseId(req.params.id);
    const result = run(db, 'DELETE FROM family_members WHERE id = ?', id);
    if (result.changes === 0) throw new HttpError(404, 'Family member not found');
    res.status(204).end();
  });

  return router;
}
