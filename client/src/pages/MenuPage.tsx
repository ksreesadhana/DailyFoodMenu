import { useState } from 'react';
import { api } from '../api';
import { Status } from '../components/Status';
import { DIET_TYPE_LABELS, MEAL_SLOT_LABELS, PRESET_TAGS, quantity, tagLabel } from '../format';
import type { AcceptedMenu, DietType, MealSlot, MenuOption, MenuRequest, MenuSuggestions, ShortIngredient } from '../types';
import { useAsync } from '../useAsync';

const MEAL_SLOTS = Object.keys(MEAL_SLOT_LABELS) as MealSlot[];
const DIET_TYPES = Object.keys(DIET_TYPE_LABELS) as DietType[];

/** The part of the day someone is most likely planning for right now. */
function upcomingMealSlot(): MealSlot {
  const hour = new Date().getHours();
  if (hour < 10) return 'BF';
  if (hour < 14) return 'LUNCH';
  if (hour < 17) return 'MID_DAY_SNACK';
  return 'DINNER';
}

const optionName = (option: MenuOption) => option.dishes.map((dish) => dish.name).join(' + ');

interface MenuPageProps {
  /** Called after a menu is accepted, since pantry stock and the replenishment list changed. */
  onStockChanged: () => void;
  onOpenReplenishment: () => void;
}

export function MenuPage({ onStockChanged, onOpenReplenishment }: MenuPageProps) {
  const [mealSlot, setMealSlot] = useState<MealSlot>(upcomingMealSlot);
  const [dietType, setDietType] = useState<DietType | undefined>();
  const [tags, setTags] = useState<string[]>([]);
  const [matchAllTags, setMatchAllTags] = useState(false);
  const [checkStock, setCheckStock] = useState(true);

  // Results always belong to the request that was last generated, not to the controls as they are now
  const [request, setRequest] = useState<MenuRequest | null>(null);
  const menu = useAsync(() => (request ? api.menuSuggestions(request) : Promise.resolve(null)), [request]);

  // Accepting a menu
  const [accepting, setAccepting] = useState(false);
  const [accepted, setAccepted] = useState<AcceptedMenu | null>(null);
  /** The option whose acceptance was refused for lack of stock, awaiting the user's decision */
  const [refused, setRefused] = useState<{ key: string; short: ShortIngredient[] } | null>(null);
  const [acceptError, setAcceptError] = useState<string | null>(null);

  const toggleTag = (tag: string) =>
    setTags((current) => (current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag]));

  function generate() {
    // A new object each time, so pressing the button again re-runs against current stock
    setRequest({ mealSlot, dietType, tags, matchAllTags: matchAllTags && tags.length > 1, checkStock });
    setAccepted(null);
    setRefused(null);
    setAcceptError(null);
  }

  async function accept(option: MenuOption, allowShortfall = false) {
    setAccepting(true);
    setAcceptError(null);
    try {
      const result = await api.acceptMenu(
        option.dishes.map((dish) => dish.id),
        allowShortfall,
      );
      if (result.status === 'INSUFFICIENT_STOCK') {
        setRefused({ key: option.key, short: result.short_ingredients });
        return;
      }
      setAccepted(result);
      setRefused(null);
      onStockChanged();
      // Stock changed, so refresh the suggestions against the new pantry
      setRequest((current) => (current ? { ...current } : current));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setAcceptError(err instanceof Error ? err.message : String(err));
    } finally {
      setAccepting(false);
    }
  }

  return (
    <section>
      <div className="card menu-controls">
        <div className="filter-group" role="group" aria-label="Part of the day">
          <span className="filter-label wide">Part of the day</span>
          {MEAL_SLOTS.map((slot) => (
            <button key={slot} className={mealSlot === slot ? 'chip active' : 'chip'} aria-pressed={mealSlot === slot} onClick={() => setMealSlot(slot)}>
              {MEAL_SLOT_LABELS[slot]}
            </button>
          ))}
        </div>

        <div className="filter-group" role="group" aria-label="Diet type">
          <span className="filter-label wide">Diet type</span>
          <button className={dietType === undefined ? 'chip active' : 'chip'} aria-pressed={dietType === undefined} onClick={() => setDietType(undefined)}>
            Any
          </button>
          {DIET_TYPES.map((type) => (
            <button key={type} className={dietType === type ? 'chip active' : 'chip'} aria-pressed={dietType === type} onClick={() => setDietType(type)}>
              {DIET_TYPE_LABELS[type]}
            </button>
          ))}
        </div>

        <div className="filter-group" role="group" aria-label="Preferences">
          <span className="filter-label wide">Preferences</span>
          {PRESET_TAGS.map((tag) => (
            <button key={tag} className={tags.includes(tag) ? 'chip active' : 'chip'} aria-pressed={tags.includes(tag)} onClick={() => toggleTag(tag)}>
              {tagLabel(tag)}
            </button>
          ))}
          {tags.length > 1 && (
            <label className="option small">
              <input type="checkbox" checked={matchAllTags} onChange={(event) => setMatchAllTags(event.target.checked)} />
              Must match all {tags.length}
            </label>
          )}
        </div>

        <div className="menu-actions">
          <label className="option">
            <input type="checkbox" checked={checkStock} onChange={(event) => setCheckStock(event.target.checked)} />
            Check pantry stock for the family
          </label>
          <button className="button primary" onClick={generate}>
            Generate menu
          </button>
        </div>
      </div>

      {accepted && <AcceptedPanel accepted={accepted} onOpenReplenishment={onOpenReplenishment} onDismiss={() => setAccepted(null)} />}

      <Status loading={menu.loading && request !== null} error={menu.error ?? acceptError} hasData={menu.data !== null} />
      {request === null && <p className="status">Choose a part of the day and any preferences, then generate menu options.</p>}
      {menu.data && request && (
        <Results
          menu={menu.data}
          request={request}
          accepting={accepting}
          refused={refused}
          onAccept={accept}
          onCancelRefused={() => setRefused(null)}
        />
      )}
    </section>
  );
}

interface AcceptedPanelProps {
  accepted: AcceptedMenu;
  onOpenReplenishment: () => void;
  onDismiss: () => void;
}

/** What accepting a menu did to the pantry. */
function AcceptedPanel({ accepted, onOpenReplenishment, onDismiss }: AcceptedPanelProps) {
  const flagged = accepted.newly_flagged;

  return (
    <div className="card accepted-panel" role="status">
      <div className="option-head">
        <h2>Menu accepted: {accepted.dishes.map((dish) => dish.name).join(' + ')}</h2>
        <button className="button" onClick={onDismiss}>
          Dismiss
        </button>
      </div>
      <p className="summary">
        {accepted.deductions.length} ingredients deducted from the pantry for {accepted.total_servings} adult servings.
      </p>

      {accepted.short_ingredients.length > 0 && (
        <p className="callout warn">
          Cooked with less than the recipe needs:{' '}
          {accepted.short_ingredients.map((item) => `${item.name} (${quantity(item.shortfall, item.unit)} short)`).join(', ')}. These are
          now used up.
        </p>
      )}
      {flagged.length > 0 && (
        <p className="callout warn">
          <span>
            {flagged.map((item) => item.name).join(', ')} {flagged.length === 1 ? 'has' : 'have'} now crossed the low-stock mark and{' '}
            {flagged.length === 1 ? 'was' : 'were'} added to the replenishment list.
          </span>
          <button className="button" onClick={onOpenReplenishment}>
            Open replenishment list
          </button>
        </p>
      )}

      <div className="dish-recipe">
        <table>
          <thead>
            <tr>
              <th>Ingredient</th>
              <th className="num">Used</th>
              <th className="num">Before</th>
              <th className="num">Now</th>
              <th className="num">Consumed</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {accepted.deductions.map((line) => (
              <tr key={line.ingredient_id}>
                <td>{line.name}</td>
                <td className="num">{quantity(line.deducted_quantity, line.unit)}</td>
                <td className="num">{quantity(line.available_before, line.unit)}</td>
                <td className="num total">{quantity(line.available_after, line.unit)}</td>
                <td className="num">{line.percent_consumed}%</td>
                <td>
                  {line.needs_replenishment && (
                    <span className="badge status-REORDER">{line.newly_flagged ? 'Low stock: added to list' : 'On replenishment list'}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function describeRequest(request: MenuRequest): string {
  const parts = [MEAL_SLOT_LABELS[request.mealSlot]];
  if (request.dietType) parts.push(DIET_TYPE_LABELS[request.dietType]);
  if (request.tags.length > 0) parts.push(request.tags.map(tagLabel).join(request.matchAllTags ? ' and ' : ' or '));
  return parts.join(' · ');
}

interface ResultsProps {
  menu: MenuSuggestions;
  request: MenuRequest;
  accepting: boolean;
  refused: { key: string; short: ShortIngredient[] } | null;
  onAccept: (option: MenuOption, allowShortfall?: boolean) => void;
  onCancelRefused: () => void;
}

function Results({ menu, request, accepting, refused, onAccept, onCancelRefused }: ResultsProps) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const cookable = menu.singles.filter((option) => option.availability?.can_cook).length;

  const list = (options: MenuOption[]) => (
    <ul className="menu-options">
      {options.map((option) => (
        <OptionCard
          key={option.key}
          option={option}
          menu={menu}
          open={openKey === option.key}
          onToggle={() => setOpenKey(openKey === option.key ? null : option.key)}
          accepting={accepting}
          refusedShort={refused?.key === option.key ? refused.short : null}
          onAccept={(allowShortfall) => onAccept(option, allowShortfall)}
          onCancelRefused={onCancelRefused}
        />
      ))}
    </ul>
  );

  return (
    <div>
      <p className="summary">
        {describeRequest(request)} · for {menu.members.length} family members ({menu.total_servings} adult servings)
        {menu.check_stock && menu.singles.length > 0 && ` · ${cookable} of ${menu.singles.length} dishes can be cooked from the pantry`}
      </p>

      {menu.members.length === 0 && (
        <p className="status error">No family members are configured, so every quantity is zero. Add members in the Family tab.</p>
      )}
      {menu.singles.length === 0 && <p className="status">No dishes match. Try fewer preferences or another part of the day.</p>}

      {menu.combos.length > 0 && (
        <>
          <h2 className="section-title">Suggested combos</h2>
          {list(menu.combos)}
        </>
      )}
      {menu.singles.length > 0 && (
        <>
          <h2 className="section-title">Single dishes</h2>
          {list(menu.singles)}
        </>
      )}
    </div>
  );
}

interface OptionCardProps {
  option: MenuOption;
  menu: MenuSuggestions;
  open: boolean;
  onToggle: () => void;
  accepting: boolean;
  /** Set when accepting this option was refused for lack of stock */
  refusedShort: ShortIngredient[] | null;
  onAccept: (allowShortfall?: boolean) => void;
  onCancelRefused: () => void;
}

function ShortList({ items }: { items: ShortIngredient[] }) {
  return (
    <ul className="short-list">
      {items.map((item) => (
        <li key={item.ingredient_id}>
          <strong>{item.name}</strong>: need {quantity(item.required_quantity, item.unit)}, have {quantity(item.available_quantity, item.unit)}{' '}
          (short by {quantity(item.shortfall, item.unit)})
        </li>
      ))}
    </ul>
  );
}

function OptionCard({ option, menu, open, onToggle, accepting, refusedShort, onAccept, onCancelRefused }: OptionCardProps) {
  const availability = option.availability;
  const stateClass = availability ? (availability.can_cook ? ' can-cook' : ' short') : '';
  // Tags from every dish in the option, requested ones first
  const allTags = [...new Set(option.dishes.flatMap((dish) => dish.tags))];
  const otherTags = allTags.filter((tag) => !option.matched_tags.includes(tag));
  const name = optionName(option);

  return (
    <li className={`card menu-option${stateClass}`}>
      <div className="dish-body">
        <div className="option-head">
          <h3 className="dish-name">{name}</h3>
          {availability &&
            (availability.can_cook ? (
              <span className="badge status-IN_STOCK">Ingredients in stock</span>
            ) : (
              <span className="badge status-REORDER">
                Short {availability.short_ingredients.length} {availability.short_ingredients.length === 1 ? 'ingredient' : 'ingredients'}
              </span>
            ))}
        </div>

        <div className="tag-row">
          {option.kind === 'COMBO' && <span className="tag slot">Combo</span>}
          {[...new Set(option.dishes.map((dish) => dish.diet_type))].map((type) => (
            <span key={type} className={type === 'HEALTH_CONSCIOUS' ? 'tag diet' : 'tag outline'}>
              {DIET_TYPE_LABELS[type]}
            </span>
          ))}
          {option.matched_tags.map((tag) => (
            <span key={tag} className="tag matched" title="Matches your preference">
              ✓ {tagLabel(tag)}
            </span>
          ))}
          {otherTags.map((tag) => (
            <span key={tag} className="tag">
              {tagLabel(tag)}
            </span>
          ))}
        </div>

        {availability && !availability.can_cook && !refusedShort && <ShortList items={availability.short_ingredients} />}
      </div>

      {refusedShort ? (
        <div className="callout warn refused" role="alert">
          <div>
            <strong>Not enough stock, so nothing was deducted.</strong>
            <ShortList items={refusedShort} />
          </div>
          <div className="form-actions">
            <button className="button danger" onClick={() => onAccept(true)} disabled={accepting}>
              Cook anyway and use up what's left
            </button>
            <button className="button" onClick={onCancelRefused} disabled={accepting}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="dish-actions">
          <button className="button" aria-expanded={open} onClick={onToggle}>
            {open ? 'Hide ingredient breakdown' : 'Ingredient breakdown'}
          </button>
          <button className="button primary" onClick={() => onAccept()} disabled={accepting || menu.members.length === 0} aria-label={`Accept menu: ${name}`}>
            Accept menu
          </button>
        </div>
      )}

      {open && (
        <div className="dish-recipe">
          <table>
            <caption>Quantities for one meal, scaled to each person's portion</caption>
            <thead>
              <tr>
                <th>Ingredient</th>
                {menu.members.map((member, index) => (
                  <th key={member.id ?? index} className="num">
                    {member.name ?? `Person ${index + 1}`}
                    <span className="th-note"> ×{member.portion_multiplier}</span>
                  </th>
                ))}
                <th className="num">Total</th>
                {availability && <th className="num">In pantry</th>}
              </tr>
            </thead>
            <tbody>
              {option.ingredients.map((line) => (
                <tr key={line.ingredient_id}>
                  <td>{line.name}</td>
                  {line.member_quantities.map((amount, index) => (
                    <td key={index} className="num">
                      {quantity(amount, line.unit)}
                    </td>
                  ))}
                  <td className="num total">{quantity(line.required_quantity, line.unit)}</td>
                  {availability && (
                    <td className={line.in_stock ? 'num' : 'num short'}>
                      {quantity(line.available_quantity, line.unit)}
                      {!line.in_stock && ' (short)'}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </li>
  );
}
