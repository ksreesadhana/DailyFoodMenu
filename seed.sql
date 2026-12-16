INSERT INTO dishes (id, name, meal_slots, diet_type, tags, base_servings) VALUES
    (1, 'Vegetable poha', '["BF"]', 'REGULAR', '[]', 2),
    (2, 'Paneer bhurji', '["BF","LUNCH","DINNER"]', 'HEALTH_CONSCIOUS', '["HIGH_PROTEIN","PANEER"]', 2),
    (3, 'Dal and rice', '["LUNCH","DINNER"]', 'REGULAR', '["HIGH_PROTEIN"]', 4),
    (4, 'Egg and vegetable scramble', '["BF","DINNER"]', 'HEALTH_CONSCIOUS', '["HIGH_PROTEIN","NO_CARBS","EGG"]', 2),
    (5, 'Fruit and yogurt bowl', '["MID_DAY_SNACK"]', 'HEALTH_CONSCIOUS', '["HIGH_PROTEIN"]', 1);

INSERT INTO ingredients (id, name, unit, initial_quantity, available_quantity) VALUES
    (1, 'Flattened rice', 'g', 1000, 750),
    (2, 'Paneer', 'g', 500, 300),
    (3, 'Lentils', 'g', 1000, 700),
    (4, 'Rice', 'g', 2000, 1600),
    (5, 'Eggs', 'pcs', 12, 8),
    (6, 'Onion', 'g', 1000, 600),
    (7, 'Tomato', 'g', 1000, 500),
    (8, 'Yogurt', 'g', 1000, 600),
    (9, 'Banana', 'pcs', 6, 4);

INSERT INTO dish_ingredients (dish_id, ingredient_id, quantity_per_serving, age_scaling_factor) VALUES
    (1, 1, 75, NULL), (1, 6, 25, NULL),
    (2, 2, 100, NULL), (2, 6, 25, NULL), (2, 7, 40, NULL),
    (3, 3, 60, NULL), (3, 4, 75, NULL),
    (4, 5, 2, NULL), (4, 7, 40, NULL),
    (5, 8, 150, NULL), (5, 9, 1, NULL);

INSERT INTO family_members (name, age, portion_multiplier) VALUES
    ('Adult', 35, 1.0), ('Child', 8, 0.6);
