import json
import tempfile
import threading
import unittest
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import app


class ApplicationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.old_db_path = app.DB_PATH
        app.DB_PATH = Path(cls.temp.name) / "test.db"
        app.initialize()
        cls.server = app.ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.url = f"http://127.0.0.1:{cls.server.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()
        app.DB_PATH = cls.old_db_path
        cls.temp.cleanup()

    def request(self, path, method="GET", data=None):
        body = json.dumps(data).encode() if data is not None else None
        request = Request(self.url + path, data=body, method=method)
        if body is not None:
            request.add_header("Content-Type", "application/json")
        try:
            response = urlopen(request)
        except HTTPError as error:
            response = error
        with response:
            return response.status, json.load(response)

    def test_seed_and_reinitialization(self):
        app.initialize()
        status, data = self.request("/api/state")
        self.assertEqual(status, 200)
        self.assertEqual({slot for dish in data["dishes"] for slot in dish["meal_slots"]}, app.SLOTS)
        self.assertTrue(data["ingredients"])
        self.assertTrue(data["dish_ingredients"])
        self.assertTrue(data["family_members"])
        self.assertEqual(len([d for d in data["dishes"] if d["name"] == "Vegetable poha"]), 1)

    def test_create_dish_recipe_and_family_member(self):
        status, dish = self.request("/api/dishes", "POST", {
            "name": "Soup", "meal_slots": ["LUNCH", "DINNER"], "diet_type": "REGULAR",
            "tags": ["HIGH_PROTEIN"], "base_servings": 4,
        })
        self.assertEqual(status, 201)
        status, ingredient = self.request("/api/ingredients", "POST", {
            "name": "Test beans", "unit": "g", "initial_quantity": 100, "available_quantity": 100,
        })
        self.assertEqual(status, 201)
        status, _ = self.request("/api/dish_ingredients", "POST", {
            "dish_id": dish["id"], "ingredient_id": ingredient["id"],
            "quantity_per_serving": 25, "age_scaling_factor": 0.8,
        })
        self.assertEqual(status, 201)
        status, member = self.request("/api/family_members", "POST", {"name": "Teen", "age": 15})
        self.assertEqual(status, 201)
        _, data = self.request("/api/state")
        stored = next(item for item in data["dishes"] if item["id"] == dish["id"])
        self.assertEqual(stored["meal_slots"], ["LUNCH", "DINNER"])
        self.assertEqual(stored["tags"], ["HIGH_PROTEIN"])
        self.assertEqual(next(item for item in data["family_members"] if item["id"] == member["id"])["portion_multiplier"], 1.2)
        self.assertTrue(any(item["dish_id"] == dish["id"] and item["age_scaling_factor"] == 0.8
                            for item in data["dish_ingredients"]))

    def test_replenishment_threshold_and_status(self):
        _, ingredient = self.request("/api/ingredients", "POST", {
            "name": "Test oats", "unit": "g", "initial_quantity": 100, "available_quantity": 16,
        })
        path = f'/api/ingredients/{ingredient["id"]}'
        def set_stock(amount):
            return self.request(path, "PATCH", {
                "initial_quantity": 100, "available_quantity": amount, "reorder_threshold_ratio": 0.15,
            })
        _, data = self.request("/api/state")
        self.assertFalse(any(item["ingredient_id"] == ingredient["id"] for item in data["replenishment_list"]))
        self.assertEqual(set_stock(15)[0], 200)
        self.assertEqual(set_stock(10)[0], 200)
        _, data = self.request("/api/state")
        entries = [item for item in data["replenishment_list"] if item["ingredient_id"] == ingredient["id"]]
        self.assertEqual(len(entries), 1)
        self.assertAlmostEqual(entries[0]["percent_consumed"], 85)
        self.assertEqual(self.request(f'/api/replenishment_list/{entries[0]["id"]}', "PATCH", {"status": "ADDED"})[0], 200)
        self.assertEqual(set_stock(100)[0], 200)
        self.assertEqual(set_stock(0)[0], 200)
        _, data = self.request("/api/state")
        entries = [item for item in data["replenishment_list"] if item["ingredient_id"] == ingredient["id"]]
        self.assertEqual([item["status"] for item in entries], ["ADDED", "PENDING"])

    def test_invalid_input_and_foreign_keys(self):
        self.assertEqual(self.request("/api/dishes", "POST", {
            "name": "Bad", "meal_slots": ["BRUNCH"], "diet_type": "REGULAR",
        })[0], 400)
        self.assertEqual(self.request("/api/ingredients", "POST", {
            "name": "Bad", "unit": "g", "initial_quantity": 0, "available_quantity": 0,
        })[0], 400)
        self.assertEqual(self.request("/api/dish_ingredients", "POST", {
            "dish_id": 999999, "ingredient_id": 1, "quantity_per_serving": 10,
        })[0], 400)
        self.assertEqual(self.request("/api/ingredients/999999", "PATCH", {
            "initial_quantity": 1, "available_quantity": 0, "reorder_threshold_ratio": 0.15,
        })[0], 404)

    def test_rejects_non_local_host(self):
        request = Request(self.url + "/api/state", headers={"Host": "example.com"})
        with self.assertRaises(HTTPError) as error:
            urlopen(request)
        self.assertEqual(error.exception.code, 403)


if __name__ == "__main__":
    unittest.main()
