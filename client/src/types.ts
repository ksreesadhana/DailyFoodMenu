export type MealSlot = 'BF' | 'LUNCH' | 'DINNER' | 'MID_DAY_SNACK';
export type DietType = 'REGULAR' | 'HEALTH_CONSCIOUS';
export type Unit = 'g' | 'ml' | 'pcs';
export type StockStatus = 'IN_STOCK' | 'LOW' | 'REORDER' | 'OUT_OF_STOCK';
export type ReplenishmentStatus = 'PENDING' | 'ADDED';

export interface Dish {
  id: number;
  name: string;
  meal_slots: MealSlot[];
  diet_type: DietType;
  tags: string[];
  base_servings: number;
  ingredients: RecipeLine[];
}

export interface RecipeLine {
  ingredient_id: number;
  name: string;
  unit: string;
  quantity_per_serving: number;
  age_scaling_factor: number | null;
}

/** What the create and update endpoints accept. */
export interface DishInput {
  name: string;
  meal_slots: MealSlot[];
  diet_type: DietType;
  tags: string[];
  base_servings: number;
  ingredients: Pick<RecipeLine, 'ingredient_id' | 'quantity_per_serving' | 'age_scaling_factor'>[];
}

export interface ScaledIngredient extends RecipeLine {
  /** Each person's share, in the same order as the members list */
  member_quantities: number[];
  /** Total needed for the household, for one meal */
  required_quantity: number;
  available_quantity: number;
  in_stock: boolean;
}

/** One dish scaled for the household: the portion calculator's result. */
export interface ScaledIngredients {
  dish_id: number;
  dish_name: string;
  total_servings: number;
  members: { id: number | null; name: string | null; age: number; age_group: string; portion_multiplier: number }[];
  ingredients: ScaledIngredient[];
}

export interface Ingredient {
  id: number;
  name: string;
  unit: string;
  initial_quantity: number;
  available_quantity: number;
  reorder_threshold_ratio: number;
  percent_consumed: number;
  percent_remaining: number;
  needs_reorder: boolean;
  stock_status: StockStatus;
}

/** What the create-ingredient endpoint accepts. */
export interface IngredientInput {
  name: string;
  unit: Unit;
  initial_quantity: number;
  reorder_threshold_ratio?: number;
}

export interface FamilyMember {
  id: number;
  name: string;
  age: number;
  age_group: string;
  age_group_label: string;
  /** What the age rule gives this member */
  default_portion_multiplier: number;
  /** The manual override, or null when the age rule is in use */
  portion_multiplier_override: number | null;
  /** The value calculations actually use */
  portion_multiplier: number;
}

export interface FamilyMemberInput {
  name: string;
  age: number;
  portion_multiplier: number | null;
}

export interface AgeGroup {
  key: string;
  label: string;
  min_age: number;
  /** null for the oldest group, which has no upper limit */
  max_age: number | null;
  portion_multiplier: number;
}

export interface ReplenishmentEntry {
  id: number;
  ingredient_id: number;
  ingredient_name: string;
  unit: string;
  initial_quantity: number;
  available_quantity: number;
  /** initial_quantity - available_quantity */
  consumed_quantity: number;
  reorder_threshold_ratio: number;
  triggered_at: string;
  percent_consumed: number;
  percent_remaining: number;
  status: ReplenishmentStatus;
}

export interface ShortIngredient {
  ingredient_id: number;
  name: string;
  unit: string;
  required_quantity: number;
  available_quantity: number;
  shortfall: number;
}

/** One ingredient's stock change when a menu is accepted. */
export interface Deduction {
  ingredient_id: number;
  name: string;
  unit: string;
  required_quantity: number;
  deducted_quantity: number;
  available_before: number;
  available_after: number;
  initial_quantity: number;
  consumed_ratio: number;
  percent_consumed: number;
  needs_replenishment: boolean;
  newly_flagged: boolean;
}

export interface AcceptedMenu {
  status: 'ACCEPTED';
  dishes: { id: number; name: string }[];
  total_servings: number;
  deductions: Deduction[];
  /** Ingredients that ran out before the meal's full requirement was met */
  short_ingredients: ShortIngredient[];
  newly_flagged: Deduction[];
}

/** The pantry cannot cover the menu; nothing was deducted. */
export interface InsufficientStock {
  status: 'INSUFFICIENT_STOCK';
  short_ingredients: ShortIngredient[];
}

/** What the menu generator is asked for. */
export interface MenuRequest {
  mealSlot: MealSlot;
  dietType?: DietType;
  tags: string[];
  matchAllTags: boolean;
  checkStock: boolean;
}

export interface MenuOption {
  key: string;
  kind: 'SINGLE' | 'COMBO';
  dishes: { id: number; name: string; meal_slots: MealSlot[]; diet_type: DietType; tags: string[]; is_side: boolean }[];
  /** Which of the requested tags this option satisfies */
  matched_tags: string[];
  /** null when stock checking was not requested */
  availability: { can_cook: boolean; short_ingredients: ShortIngredient[] } | null;
  /** Everything the option needs for one meal; combos are merged */
  ingredients: ScaledIngredient[];
}

export interface MenuSuggestions {
  meal_slot: MealSlot;
  check_stock: boolean;
  total_servings: number;
  members: ScaledIngredients['members'];
  singles: MenuOption[];
  combos: MenuOption[];
}
