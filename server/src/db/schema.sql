-- Daily Food Menu: database schema (SQLite)
--
-- SQLite has no native array type, so the array columns (dishes.meal_slots,
-- dishes.tags) are stored as JSON arrays of strings and guarded by CHECK
-- constraints. Allowed values are validated in the application layer
-- (see src/domain/constants.ts).

CREATE TABLE IF NOT EXISTS dishes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  -- JSON array, values from: BF, LUNCH, DINNER, MID_DAY_SNACK
  meal_slots    TEXT    NOT NULL
                CHECK (json_valid(meal_slots)
                       AND json_type(meal_slots) = 'array'
                       AND json_array_length(meal_slots) > 0),
  diet_type     TEXT    NOT NULL DEFAULT 'REGULAR'
                CHECK (diet_type IN ('REGULAR', 'HEALTH_CONSCIOUS')),
  -- JSON array of free-form tags, e.g. HIGH_PROTEIN, NO_CARBS, KETO, EGG, PANEER
  tags          TEXT    NOT NULL DEFAULT '[]'
                CHECK (json_valid(tags) AND json_type(tags) = 'array'),
  -- Number of adult-sized servings the recipe is normally cooked for
  base_servings INTEGER NOT NULL DEFAULT 4 CHECK (base_servings > 0)
);

CREATE TABLE IF NOT EXISTS ingredients (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  name                    TEXT NOT NULL UNIQUE COLLATE NOCASE,
  unit                    TEXT NOT NULL CHECK (unit IN ('g', 'ml', 'pcs')),
  -- Quantity on hand right after the last restock
  initial_quantity        REAL NOT NULL CHECK (initial_quantity > 0),
  available_quantity      REAL NOT NULL CHECK (available_quantity >= 0),
  -- Reorder once available / initial drops to this ratio.
  -- 0.15 means "flag when 85% has been consumed".
  reorder_threshold_ratio REAL NOT NULL DEFAULT 0.15
                          CHECK (reorder_threshold_ratio > 0 AND reorder_threshold_ratio < 1)
);

-- Recipe table: which ingredients a dish uses, per single adult serving.
CREATE TABLE IF NOT EXISTS dish_ingredients (
  dish_id              INTEGER NOT NULL REFERENCES dishes(id)      ON DELETE CASCADE,
  ingredient_id        INTEGER NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
  quantity_per_serving REAL    NOT NULL CHECK (quantity_per_serving > 0),
  -- Optional extra multiplier applied to this ingredient for kids and seniors
  -- (e.g. 0.5 for chilli). NULL means "no adjustment".
  age_scaling_factor   REAL    CHECK (age_scaling_factor IS NULL OR age_scaling_factor > 0),
  PRIMARY KEY (dish_id, ingredient_id)
);

CREATE INDEX IF NOT EXISTS idx_dish_ingredients_ingredient
  ON dish_ingredients (ingredient_id);

CREATE TABLE IF NOT EXISTS family_members (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  name               TEXT    NOT NULL,
  age                INTEGER NOT NULL CHECK (age >= 0 AND age <= 120),
  -- Manual override. NULL means "derive from the member's age group"
  -- (see src/domain/portions.ts); the API always returns the effective value.
  portion_multiplier REAL    CHECK (portion_multiplier IS NULL OR portion_multiplier > 0)
);

-- Ingredients that crossed their reorder threshold.
-- At most one open entry per ingredient; the entry is removed on restock.
CREATE TABLE IF NOT EXISTS replenishment_list (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  ingredient_id    INTEGER NOT NULL UNIQUE REFERENCES ingredients(id) ON DELETE CASCADE,
  triggered_at     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  percent_consumed REAL    NOT NULL CHECK (percent_consumed >= 0 AND percent_consumed <= 100),
  -- PENDING: needs buying. ADDED: already put on the shopping list.
  status           TEXT    NOT NULL DEFAULT 'PENDING'
                   CHECK (status IN ('PENDING', 'ADDED'))
);

CREATE INDEX IF NOT EXISTS idx_replenishment_status
  ON replenishment_list (status);
