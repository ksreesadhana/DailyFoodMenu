# DailyFoodMenu

A web app for planning home-cooked meals and keeping the pantry stocked. It suggests menus for each part of the day, scales ingredient quantities to the ages of the people eating, deducts what a meal uses from pantry stock, and lists ingredients for replenishment once 85% of their stock has been used.

- [Run the app](#run-the-app)
- [Seed sample data](#seed-sample-data)
- [Using the app](#using-the-app)
- [Testing](#testing)
- [How it works](#how-it-works)
- [API reference](#api-reference)
- [Project structure](#project-structure)
- [Troubleshooting](#troubleshooting)

## Run the app

You need **Node.js 24 or newer**. Nothing else: the database is SQLite, built into Node, and the server runs TypeScript directly.

```bash
npm install
npm run dev
```

Open **http://localhost:5173**. The API runs on http://localhost:3001. On first start the database is created at `server/data/pantry.db` and filled with sample data.

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the API (restarts on changes) and the web client together |
| `npm run db:seed` | Wipes the database and reloads the sample data |
| `npm test` | Runs all automated tests |
| `npm run typecheck` | Type-checks server and client |
| `npm run build` then `npm start` | Production mode: builds the client and serves everything from http://localhost:3001 |

Settings, as environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3001` | Port the API listens on |
| `DB_PATH` | `server/data/pantry.db` | Database file. Use a different path to keep a separate copy |

## Seed sample data

```bash
npm run db:seed
```

This **deletes everything in the database** and loads:

- 30 dishes across breakfast, lunch, dinner and mid-day snacks, with recipes and tags
- 41 pantry ingredients, five of them deliberately low so the replenishment list is not empty
- a family of five: a senior (68), two adults (38 with a manual portion override, and 35), a teen (15) and a young child (4)

Seeding also happens automatically when the server starts with an empty database. The data is defined in `server/src/db/seed-data.ts`.

To try seeding without touching your real data, point it at another file:

```bash
DB_PATH=./scratch.db npm run db:seed        # macOS, Linux, Git Bash
$env:DB_PATH = "./scratch.db"; npm run db:seed   # PowerShell
```

## Using the app

The five tabs follow the order of a day's use:

1. **Menu.** Pick a part of the day, optionally a diet type and preferences (Protein focused, No carbs, Keto, Egg recipe, Paneer based), and press **Generate menu**. Options that can be cooked from the pantry are marked in green; others list what is short. Open **Ingredient breakdown** for quantities per family member and in total. **Accept menu** deducts the ingredients from the pantry.
2. **Dishes.** The catalog. Add or edit a dish: name, meal slots, diet type, tags, and the recipe as pantry ingredients with a quantity per serving.
3. **Pantry.** Every ingredient with available and initial quantity, percent left and used, and a status. Add ingredients, correct quantities, top up or refill.
4. **Replenishment.** Ingredients that have reached 85% used. Mark them as added to the shopping list, or restock them, which removes them from the list.
5. **Family.** Members with name and age. Portions follow the age rules unless you set a manual override.

## Testing

### Automated tests

```bash
npm test
```

Runs 37 tests in about a second. They start the real API on a random port with a private in-memory database, so they never touch your data and need no running server.

Each module has its own file, which can be run on its own:

| Module | Command | What it covers |
| --- | --- | --- |
| Full workflow | `npm run test:workflow` | End to end from an empty database: stock the pantry, create a tagged dish, configure a multi-age family, verify scaling, generate and accept a menu, verify quantities in the database, cross 85%, replenish |
| Dish catalog | `node --test server/test/dishes.test.ts` | Create, update, delete; tags and meal slots; search and filters; input validation |
| Pantry and replenishment list | `node --test server/test/pantry.test.ts` | Adding ingredients, stock status, top up and refill, the reorder threshold, guarded delete |
| Family and portion scaling | `node --test server/test/family.test.ts` | Age rules at every boundary, manual override, `calculateScaledIngredients`, member CRUD |
| Menu generator | `node --test server/test/menu.test.ts` | Slot, diet and tag filters; ranking; stock check; combos |
| Menu acceptance | `node --test server/test/acceptance.test.ts` | Exact deduction, the 85% rule, insufficient stock, never negative |
| Edge cases | `node --test server/test/edge-cases.test.ts` | Malformed requests, quantity limits, the exact 85% boundary, all-or-nothing combos, no rounding drift, empty family |

The tests cover the server: the API, the calculation and ranking logic, and the database. There are no automated browser tests; use the manual checks below for the screens.

### Manual checks, module by module

Start from fresh sample data (`npm run db:seed`, then `npm run dev`). With the sample family, one meal is 4.5 adult servings.

**Dish catalog (Dishes tab)**

1. Press **+ Add dish**. Enter "Paneer Wrap", tick Lunch and Dinner, choose Health conscious, tick Paneer based and Protein focused, and add a custom tag "Kid friendly".
2. Under Recipe ingredients choose Paneer at 90 g and Whole Wheat Atta at 60 g. Save.
3. Search for "wrap": the card shows both meal slot badges, the diet type, the three tags and both ingredients.
4. Pressing Save on an empty form shows "Enter a dish name."; saving a second "Paneer Wrap" is refused as a duplicate.

**Pantry (Pantry tab)**

1. Press **+ Add ingredient**: "Jaggery", grams, 1000. It appears at 100% left, 0% used, In stock.
2. Change its Available to 120 and press Enter: 12% left, 88% used, status Reorder.
3. Type 500 in the top-up box and press **Top up**: 620 g available of 620 g initial, 0% used.

**Family and portion scaling (Family tab)**

1. The side panel lists the rules: under 5 is ×0.4, 5–12 is ×0.7, 13–64 is ×1, 65+ is ×0.85.
2. Press **+ Add member**: "Riya", age 9. The form shows "Child, ×0.7" as you type. Save: the summary changes from 4.5 to 5.2 adult servings.
3. Edit Riya, choose Manual override and enter 1.5: her row shows ×1.5 with a Manual badge.
4. On the Dishes tab, open **Family quantities** on any dish: the totals reflect the new family size.

**Menu generator (Menu tab)**

1. Choose Dinner and press **Generate menu**. You get suggested combos and single dishes; cookable ones come first with a green badge.
2. Tick Paneer based and generate again: every option is short of paneer (the sample pantry has 100 g) and says by how much.
3. Open **Ingredient breakdown** on any option: one column per family member, a total, and the pantry quantity.

**Menu acceptance and the 85% rule (Menu, then Replenishment)**

1. Reseed (`npm run db:seed`) and reload the page so the numbers below match.
2. On the Menu tab choose Breakfast, generate, and press **Accept menu** on Kanda Poha.
3. The result panel shows Poha going from 400 g to 130 g, 87% consumed, with "Low stock: added to list". The Replenishment tab count goes from 5 to 6.
4. Press **Accept menu** on Kanda Poha again: it is refused with "Not enough stock, so nothing was deducted." **Cook anyway** takes Poha to exactly 0 g.

**Replenishment (Replenishment tab)**

1. Poha is listed with its consumed and remaining amounts.
2. **Add to shopping list** changes its status and lowers the tab count; **Undo** reverses it.
3. **Restock to 1,000 g** refills it and removes it from the list.

## How it works

### Data model

| Table | Columns |
| --- | --- |
| `dishes` | `id`, `name`, `meal_slots`, `diet_type`, `tags`, `base_servings` |
| `ingredients` | `id`, `name`, `unit`, `initial_quantity`, `available_quantity`, `reorder_threshold_ratio` |
| `dish_ingredients` | `dish_id`, `ingredient_id`, `quantity_per_serving`, `age_scaling_factor` |
| `family_members` | `id`, `name`, `age`, `portion_multiplier` |
| `replenishment_list` | `id`, `ingredient_id`, `triggered_at`, `percent_consumed`, `status` |

The schema is `server/src/db/schema.sql`. Points that are not obvious from the column names:

- **`meal_slots` and `tags`** are JSON arrays of strings, because SQLite has no array type. Slots are `BF`, `LUNCH`, `DINNER`, `MID_DAY_SNACK`. Tags are free-form and stored in capitals with underscores; the screens show friendlier names:

  | Stored | Shown as |
  | --- | --- |
  | `HIGH_PROTEIN` | Protein focused |
  | `NO_CARBS` | No carbs |
  | `KETO` | Keto |
  | `EGG` | Egg recipe |
  | `PANEER` | Paneer based |
  | `SIDE` | Side (marks an accompaniment, used for combos) |

- **`quantity_per_serving`** is for one adult serving.
- **`age_scaling_factor`** is an optional extra multiplier on one recipe line for children under 13 and seniors, on top of their smaller portion. Chilli at `0.5` gives them half as much chilli as their portion alone would.
- **`portion_multiplier`** is the manual override. When it is `NULL` the age rule applies.
- **`reorder_threshold_ratio`** defaults to `0.15`, which is the 85% rule. An ingredient can have its own value.
- **`replenishment_list`** holds at most one entry per ingredient: `PENDING` when it needs buying, `ADDED` once it is on the shopping list. Restocking removes the entry.

### Age-based portions

| Age | Group | Portion |
| --- | --- | --- |
| Under 5 | Young child | ×0.4 |
| 5 to 12 | Child | ×0.7 |
| 13 to 64 | Teen / adult | ×1.0 |
| 65 and over | Senior | ×0.85 |

The rules are one table in `server/src/domain/portions.ts`. A member's manual override replaces the rule for that person.

`createPortionCalculator(db).calculateScaledIngredients(dishId, familyMembers)` in `server/src/services/portion-calculator.ts` returns what one meal of a dish needs. For each ingredient, each person contributes:

```
quantity_per_serving × portion multiplier × age_scaling_factor (children and seniors only)
```

`familyMembers` is any array of `{ age, portion_multiplier? }`, so it works for the stored family, part of it, or guests. The result has each person's share and the total, plus the pantry quantity and whether it is enough. It returns `null` for an unknown dish.

### Menu generation

`createMenuGenerator(db).generate(request)` in `server/src/services/menu-generator.ts`:

- **Query:** dishes served in the chosen part of the day, of the diet type if one is given, carrying the requested tags (at least one by default, or all of them).
- **Ranking:** most requested tags matched; then, with stock checking on, options that can be cooked from the pantry, then fewest short ingredients; then full dishes before sides; then name.
- **Combos:** each top-ranked main dish is paired with a side. A dish is a side if it is tagged `SIDE` or has three or fewer ingredients. Both dishes must pass the filters, and their needs are added together before comparing against stock.

### Accepting a menu and the 85% rule

`createMenuAcceptance(db).accept(request)` in `server/src/services/menu-acceptance.ts` runs in one database transaction:

1. Calculates the age-scaled quantity of every ingredient for the people eating, adding the dishes of a combo together.
2. Compares that with stock. If anything is short the menu is refused and nothing changes. With `allow_shortfall` the meal goes ahead and the short ingredient is used up. Stock never goes below zero.
3. Deducts from `available_quantity`, then checks each affected ingredient:

   ```
   consumed_ratio = (initial_quantity - available_quantity) / initial_quantity
   ```

   At `consumed_ratio >= 0.85` the ingredient is added to `replenishment_list`.

The same check runs after every stock change, including edits on the Pantry tab. The mark is `1 - reorder_threshold_ratio`, so an ingredient with its own ratio is flagged at its own level. Restocking sets `initial_quantity` to the new stock level, which starts the consumption count again from 0%.

### Validation and errors

Every endpoint validates its input and answers with a JSON body of the form `{ "error": "..." }`:

| Status | When |
| --- | --- |
| 400 | Missing or invalid input: an empty name, an unknown meal slot or unit, a negative or absurdly large quantity, an age outside 0–120, malformed JSON, an id that is not a positive whole number |
| 404 | The dish, ingredient, family member, replenishment entry or route does not exist |
| 409 | A conflict: a duplicate dish or ingredient name, deleting an ingredient a recipe still uses, or accepting a menu without enough stock |
| 500 | An unexpected failure, logged on the server |

Limits: quantities up to 1,000,000; recipes serving up to 100; portion multipliers and age factors up to 5; one to four dishes per accepted menu. The web client shows these messages next to the form or list they relate to, reports when the server cannot be reached, and contains a crash on one page so the rest of the app stays usable.

## API reference

All paths are under `/api`.

| Method and path | Purpose |
| --- | --- |
| `GET /meta` | Allowed values and age groups |
| `GET /dishes?q=&meal_slot=&diet_type=&tag=` | List dishes with their recipes. `q` matches dish or ingredient names |
| `GET /dishes/:id` | One dish with its recipe |
| `GET /dishes/:id/scaled-ingredients?member_ids=` | One meal of the dish scaled for the family, or for the listed members |
| `POST /dishes` | Create a dish: `name`, `meal_slots`, `diet_type`, `tags`, `base_servings`, `ingredients` |
| `PUT /dishes/:id` | Replace a dish and its whole recipe |
| `DELETE /dishes/:id` | Delete a dish and its recipe |
| `GET /menu/suggestions?meal_slot=&diet_type=&tags=&match_all_tags=&check_stock=&member_ids=` | Menu options with availability and ingredient breakdown. Only `meal_slot` is required |
| `POST /menu/accept` | Cook a menu: `dish_ids`, optional `member_ids` and `allow_shortfall`. Returns each deduction and newly flagged ingredients, or 409 with the short ingredients |
| `GET /ingredients` | Pantry with percent remaining and consumed, and stock status |
| `POST /ingredients` | Add an ingredient: `name`, `unit`, `initial_quantity`, optional `reorder_threshold_ratio`. It starts full |
| `PATCH /ingredients/:id` | Set `available_quantity` |
| `POST /ingredients/:id/restock` | Top up by `add_quantity`, or refill to the initial quantity when omitted |
| `DELETE /ingredients/:id` | Delete an ingredient no recipe uses |
| `GET /family-members` | Members with age group, rule multiplier, override and effective multiplier |
| `POST /family-members` | Add a member: `name`, `age`, optional `portion_multiplier` |
| `PUT /family-members/:id` | Update a member. A null or omitted `portion_multiplier` clears the override |
| `DELETE /family-members/:id` | Remove a member |
| `GET /replenishment?status=` | The low-stock list with consumed and remaining amounts |
| `PATCH /replenishment/:id` | Set `status` to `PENDING` or `ADDED` |

## Project structure

```
server/
  src/
    db/
      schema.sql             Table definitions
      connection.ts          Opens the database, applies the schema, query helpers
      seed-data.ts           Sample dishes, ingredients and family
      seed.ts                Loads the sample data
    domain/
      constants.ts           Meal slots, diet types, units, limits
      portions.ts            Age groups and portion scaling
      replenishment.ts       consumed_ratio, the 85% rule, stock status
    services/
      portion-calculator.ts  calculateScaledIngredients(dishId, familyMembers)
      menu-generator.ts      Menu query, ranking and combos
      menu-acceptance.ts     Accept a menu: deduct stock, flag depleted ingredients
    routes/                  One Express router per resource; input validation
    http.ts                  Error types and the error handler
    app.ts                   Wires the routers together
    index.ts                 Entry point
  scripts/seed.ts            npm run db:seed
  test/                      One test file per module, plus helpers.ts
client/
  src/
    pages/                   Menu, Dishes, Pantry, Replenishment, Family
    components/              Forms, modals, error boundary
    api.ts                   Typed API client
    types.ts                 API types
```

## Troubleshooting

- **"SQLite is an experimental feature" warning.** Expected. Node prints it once when its built-in SQLite module loads.
- **Port already in use.** Another copy is running. Stop it, or start the API on another port with `PORT`. If you change the API port, update the proxy target in `client/vite.config.ts` to match.
- **The page says it cannot reach the server.** The API is not running or crashed; check the terminal running `npm run dev`.
- **Numbers do not match the manual checks.** They assume fresh sample data. Run `npm run db:seed` and reload the page.
- **Build tooling note.** The root `package.json` overrides `rollup` with `@rollup/wasm-node`, Rollup's WebAssembly build, because Windows Application Control on the original development machine blocks Rollup's native binary. On a machine without that restriction you can remove the override for faster builds.
