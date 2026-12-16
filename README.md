# Daily Food Menu

A small home-cooked meal and pantry manager. View and add dishes and their
per-serving recipes, track pantry quantities, and record family portions.

## Run

Requires Python 3.9+ with SQLite's JSON functions enabled. No packages are
required.

```sh
python3 app.py
```

Open http://127.0.0.1:8000. The SQLite database is created and seeded on first
run as `dailyfoodmenu.db`. Set `DAILY_FOOD_DB` to change its location or `PORT`
to change the port. The server listens on localhost.

The initial quantity is the baseline for consumption. When the available
quantity falls to or below the reorder threshold ratio (default 0.15), a pending
replenishment entry is created. Mark it added after adding it to your shopping
list; this does not change stock. Update the baseline and available quantity
when restocking. Only one pending entry per ingredient is created at a time.

Family portion multipliers default to 0.6 for children under 13, 1.2 for teens,
1.0 for adults and 0.8 for seniors aged 65 or older; they can be overridden
when adding a member. Recipe quantities are per serving, and an optional age
scaling factor can be recorded for an ingredient.

Run the focused tests with `python3 -m unittest -v`.
