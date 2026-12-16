PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS dishes (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    meal_slots TEXT NOT NULL CHECK (json_valid(meal_slots) AND json_type(meal_slots) = 'array'),
    diet_type TEXT NOT NULL CHECK (diet_type IN ('REGULAR', 'HEALTH_CONSCIOUS')),
    tags TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags) AND json_type(tags) = 'array'),
    base_servings REAL NOT NULL DEFAULT 1 CHECK (base_servings > 0)
);

CREATE TABLE IF NOT EXISTS ingredients (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(trim(name)) > 0),
    unit TEXT NOT NULL CHECK (length(trim(unit)) > 0),
    initial_quantity REAL NOT NULL CHECK (initial_quantity > 0),
    available_quantity REAL NOT NULL CHECK (available_quantity >= 0),
    reorder_threshold_ratio REAL NOT NULL DEFAULT 0.15 CHECK (reorder_threshold_ratio BETWEEN 0 AND 1)
);

CREATE TABLE IF NOT EXISTS dish_ingredients (
    dish_id INTEGER NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
    ingredient_id INTEGER NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
    quantity_per_serving REAL NOT NULL CHECK (quantity_per_serving > 0),
    age_scaling_factor REAL CHECK (age_scaling_factor > 0),
    PRIMARY KEY (dish_id, ingredient_id)
);

CREATE TABLE IF NOT EXISTS family_members (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    age INTEGER NOT NULL CHECK (age BETWEEN 0 AND 130),
    portion_multiplier REAL NOT NULL CHECK (portion_multiplier > 0)
);

CREATE TABLE IF NOT EXISTS replenishment_list (
    id INTEGER PRIMARY KEY,
    ingredient_id INTEGER NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
    triggered_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    percent_consumed REAL NOT NULL CHECK (percent_consumed BETWEEN 0 AND 100),
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ADDED'))
);

CREATE UNIQUE INDEX IF NOT EXISTS one_pending_replenishment_per_ingredient
    ON replenishment_list(ingredient_id) WHERE status = 'PENDING';
