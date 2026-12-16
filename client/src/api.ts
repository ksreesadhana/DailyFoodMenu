import type {
  AcceptedMenu,
  InsufficientStock,
  Dish,
  DishInput,
  AgeGroup,
  FamilyMember,
  FamilyMemberInput,
  Ingredient,
  IngredientInput,
  ReplenishmentEntry,
  MenuRequest,
  MenuSuggestions,
  ReplenishmentStatus,
  ScaledIngredients,
} from './types';

/** A failed request, keeping the status and any JSON body the server sent. */
class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    });
  } catch {
    // fetch only rejects when no response arrived at all
    throw new ApiError('Cannot reach the server. Check that it is running, then try again.', 0, null);
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    // A 5xx without our JSON error body usually means the API process is down behind the dev proxy
    const fallback = res.status >= 500 ? 'The server ran into a problem. Check that it is running, then try again.' : `Request failed (${res.status})`;
    throw new ApiError(body?.error ?? fallback, res.status, body);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export const api = {
  dishes: () => request<Dish[]>('/dishes'),
  createDish: (input: DishInput) => request<Dish>('/dishes', { method: 'POST', body: JSON.stringify(input) }),
  updateDish: (id: number, input: DishInput) =>
    request<Dish>(`/dishes/${id}`, { method: 'PUT', body: JSON.stringify(input) }),
  deleteDish: (id: number) => request<void>(`/dishes/${id}`, { method: 'DELETE' }),
  /** One meal of the dish, scaled for the whole household. */
  scaledIngredients: (dishId: number) => request<ScaledIngredients>(`/dishes/${dishId}/scaled-ingredients`),
  ingredients: () => request<Ingredient[]>('/ingredients'),
  setAvailable: (id: number, availableQuantity: number) =>
    request<Ingredient>(`/ingredients/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ available_quantity: availableQuantity }),
    }),
  createIngredient: (input: IngredientInput) =>
    request<Ingredient>('/ingredients', { method: 'POST', body: JSON.stringify(input) }),
  /** Tops up by `addQuantity`, or refills to the current baseline when omitted. Either way the baseline resets. */
  restock: (id: number, addQuantity?: number) =>
    request<Ingredient>(`/ingredients/${id}/restock`, { method: 'POST', body: JSON.stringify({ add_quantity: addQuantity }) }),
  deleteIngredient: (id: number) => request<void>(`/ingredients/${id}`, { method: 'DELETE' }),
  menuSuggestions(menu: MenuRequest) {
    const params = new URLSearchParams({ meal_slot: menu.mealSlot });
    if (menu.dietType) params.set('diet_type', menu.dietType);
    if (menu.tags.length > 0) params.set('tags', menu.tags.join(','));
    if (menu.matchAllTags) params.set('match_all_tags', 'true');
    if (menu.checkStock) params.set('check_stock', 'true');
    return request<MenuSuggestions>(`/menu/suggestions?${params}`);
  },
  /**
   * Cooks the menu, deducting its ingredients from the pantry. Resolves with
   * INSUFFICIENT_STOCK (nothing deducted) when something is short, unless
   * allowShortfall is set.
   */
  async acceptMenu(dishIds: number[], allowShortfall = false): Promise<AcceptedMenu | InsufficientStock> {
    try {
      return await request<AcceptedMenu>('/menu/accept', {
        method: 'POST',
        body: JSON.stringify({ dish_ids: dishIds, allow_shortfall: allowShortfall }),
      });
    } catch (err) {
      const body = err instanceof ApiError && err.status === 409 ? (err.body as InsufficientStock | null) : null;
      if (body?.status === 'INSUFFICIENT_STOCK') return body;
      throw err;
    }
  },
  familyMembers: () => request<FamilyMember[]>('/family-members'),
  createFamilyMember: (input: FamilyMemberInput) =>
    request<FamilyMember>('/family-members', { method: 'POST', body: JSON.stringify(input) }),
  updateFamilyMember: (id: number, input: FamilyMemberInput) =>
    request<FamilyMember>(`/family-members/${id}`, { method: 'PUT', body: JSON.stringify(input) }),
  deleteFamilyMember: (id: number) => request<void>(`/family-members/${id}`, { method: 'DELETE' }),
  ageGroups: () => request<{ age_groups: AgeGroup[] }>('/meta').then((meta) => meta.age_groups),
  replenishment: () => request<ReplenishmentEntry[]>('/replenishment'),
  setReplenishmentStatus: (id: number, status: ReplenishmentStatus) =>
    request<ReplenishmentEntry>(`/replenishment/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
};
