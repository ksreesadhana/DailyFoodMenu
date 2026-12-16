import json
import math
import os
import sqlite3
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get("DAILY_FOOD_DB", ROOT / "dailyfoodmenu.db"))
SLOTS = {"BF", "LUNCH", "DINNER", "MID_DAY_SNACK"}
DIETS = {"REGULAR", "HEALTH_CONSCIOUS"}


def connect():
    db = sqlite3.connect(DB_PATH, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db


def initialize():
    with connect() as db:
        db.executescript((ROOT / "schema.sql").read_text())
        if db.execute("PRAGMA user_version").fetchone()[0] == 0:
            db.executescript((ROOT / "seed.sql").read_text() + "\nPRAGMA user_version = 1;")


def text(data, key):
    value = data.get(key)
    if not isinstance(value, str) or not value.strip() or len(value) > 200:
        raise ValueError(f"{key} must be a non-empty string of at most 200 characters")
    return value.strip()


def number(data, key, *, minimum=0, maximum=None, default=None, inclusive=True):
    value = data.get(key, default)
    if (isinstance(value, bool) or not isinstance(value, (int, float))
            or not math.isfinite(value) or value < minimum
            or (not inclusive and value == minimum)
            or (maximum is not None and value > maximum)):
        raise ValueError(f"Invalid {key}")
    return value


def positive_id(data, key):
    value = number(data, key, minimum=1)
    if not isinstance(value, int):
        raise ValueError(f"Invalid {key}")
    return value


def string_list(data, key, allowed=None):
    value = data.get(key, [])
    if (not isinstance(value, list) or len(value) > 30
            or any(not isinstance(item, str) or not item.strip() or len(item) > 100 for item in value)
            or (allowed is not None and any(item not in allowed for item in value))):
        raise ValueError(f"Invalid {key}")
    return list(dict.fromkeys(item.strip() for item in value))


def update_replenishment(db, ingredient_id):
    ingredient = db.execute("SELECT * FROM ingredients WHERE id = ?", (ingredient_id,)).fetchone()
    if ingredient["available_quantity"] / ingredient["initial_quantity"] <= ingredient["reorder_threshold_ratio"]:
        consumed = max(0, min(100, 100 * (1 - ingredient["available_quantity"] / ingredient["initial_quantity"])))
        db.execute(
            "INSERT OR IGNORE INTO replenishment_list (ingredient_id, percent_consumed) VALUES (?, ?)",
            (ingredient_id, consumed),
        )


def state(db):
    result = {}
    for table in ("dishes", "ingredients", "dish_ingredients", "family_members", "replenishment_list"):
        result[table] = [dict(row) for row in db.execute(f"SELECT * FROM {table} ORDER BY rowid")]
    for dish in result["dishes"]:
        dish["meal_slots"] = json.loads(dish["meal_slots"])
        dish["tags"] = json.loads(dish["tags"])
    return result


def create(db, resource, data):
    if resource == "dishes":
        slots = string_list(data, "meal_slots", SLOTS)
        if not slots:
            raise ValueError("Select at least one meal slot")
        diet = text(data, "diet_type")
        if diet not in DIETS:
            raise ValueError("Invalid diet_type")
        cursor = db.execute(
            "INSERT INTO dishes (name, meal_slots, diet_type, tags, base_servings) VALUES (?, ?, ?, ?, ?)",
            (text(data, "name"), json.dumps(slots), diet, json.dumps(string_list(data, "tags")),
             number(data, "base_servings", minimum=0, inclusive=False, default=1)),
        )
    elif resource == "ingredients":
        cursor = db.execute(
            "INSERT INTO ingredients (name, unit, initial_quantity, available_quantity, reorder_threshold_ratio) VALUES (?, ?, ?, ?, ?)",
            (text(data, "name"), text(data, "unit"), number(data, "initial_quantity", inclusive=False),
             number(data, "available_quantity"), number(data, "reorder_threshold_ratio", maximum=1, default=0.15)),
        )
        update_replenishment(db, cursor.lastrowid)
    elif resource == "family_members":
        age = number(data, "age", maximum=130)
        if not isinstance(age, int):
            raise ValueError("Age must be a whole number")
        default = 0.6 if age < 13 else 1.2 if age < 20 else 0.8 if age >= 65 else 1.0
        cursor = db.execute(
            "INSERT INTO family_members (name, age, portion_multiplier) VALUES (?, ?, ?)",
            (text(data, "name"), age, number(data, "portion_multiplier", inclusive=False, default=default)),
        )
    elif resource == "dish_ingredients":
        factor = data.get("age_scaling_factor")
        if factor is not None:
            factor = number(data, "age_scaling_factor", inclusive=False)
        cursor = db.execute(
            "INSERT INTO dish_ingredients (dish_id, ingredient_id, quantity_per_serving, age_scaling_factor) VALUES (?, ?, ?, ?)",
            (positive_id(data, "dish_id"), positive_id(data, "ingredient_id"),
             number(data, "quantity_per_serving", inclusive=False), factor),
        )
    else:
        raise LookupError("Unknown resource")
    return {"id": cursor.lastrowid}


def update(db, resource, item_id, data):
    if resource == "ingredients":
        initial = number(data, "initial_quantity", inclusive=False)
        available = number(data, "available_quantity")
        ratio = number(data, "reorder_threshold_ratio", maximum=1)
        cursor = db.execute(
            "UPDATE ingredients SET initial_quantity = ?, available_quantity = ?, reorder_threshold_ratio = ? WHERE id = ?",
            (initial, available, ratio, item_id),
        )
        if cursor.rowcount:
            update_replenishment(db, item_id)
    elif resource == "replenishment_list":
        if data.get("status") != "ADDED":
            raise ValueError("Status must be ADDED")
        cursor = db.execute("UPDATE replenishment_list SET status = 'ADDED' WHERE id = ?", (item_id,))
    else:
        raise LookupError("Unknown resource")
    if not cursor.rowcount:
        raise LookupError("Item not found")
    return {"ok": True}


class Handler(BaseHTTPRequestHandler):
    def valid_host(self):
        port = self.server.server_port
        allowed = {f"127.0.0.1:{port}", f"localhost:{port}"}
        if port == 80:
            allowed.update(("127.0.0.1", "localhost"))
        if self.headers.get("Host", "").lower() not in allowed:
            self.respond(403, {"error": "Invalid host"})
            return False
        return True

    def respond(self, status, body, content_type="application/json; charset=utf-8"):
        if isinstance(body, (dict, list)):
            body = json.dumps(body, allow_nan=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if not self.valid_host():
            return
        path = urlsplit(self.path).path
        if path == "/api/state":
            with connect() as db:
                self.respond(200, state(db))
            return
        files = {"/": ("index.html", "text/html; charset=utf-8"),
                 "/app.js": ("app.js", "text/javascript; charset=utf-8"),
                 "/style.css": ("style.css", "text/css; charset=utf-8")}
        if path not in files:
            self.respond(404, {"error": "Not found"})
            return
        name, content_type = files[path]
        self.respond(200, (ROOT / "static" / name).read_bytes(), content_type)

    def mutate(self, method):
        if not self.valid_host():
            return
        try:
            if self.headers.get_content_type() != "application/json":
                raise ValueError("Content-Type must be application/json")
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 65536:
                raise ValueError("Invalid request size")
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict):
                raise ValueError("Expected a JSON object")
            parts = urlsplit(self.path).path.strip("/").split("/")
            with connect() as db:
                if method == "POST" and len(parts) == 2 and parts[0] == "api":
                    result = create(db, parts[1], data)
                elif method == "PATCH" and len(parts) == 3 and parts[0] == "api" and parts[2].isdigit():
                    result = update(db, parts[1], int(parts[2]), data)
                else:
                    raise LookupError("Not found")
            self.respond(201 if method == "POST" else 200, result)
        except LookupError as exc:
            self.respond(404, {"error": str(exc)})
        except (ValueError, sqlite3.IntegrityError, OverflowError) as exc:
            self.respond(400, {"error": str(exc)})

    def do_POST(self):
        self.mutate("POST")

    def do_PATCH(self):
        self.mutate("PATCH")


if __name__ == "__main__":
    initialize()
    port = int(os.environ.get("PORT", "8000"))
    print(f"DailyFoodMenu running at http://127.0.0.1:{port}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
