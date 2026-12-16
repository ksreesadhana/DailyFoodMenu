"use strict";

const $ = (selector) => document.querySelector(selector);
const message = $("#message");
let data;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

async function request(path, method, body) {
  const response = await fetch(path, method ? {
    method, headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)
  } : {});
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Request failed");
  return result;
}

async function refresh() {
  data = await request("/api/state");
  render();
}

function options(selector, items) {
  const select = $(selector);
  const selected = select.value;
  select.replaceChildren(...items.map((item) => {
    const option = element("option", item.name);
    option.value = item.id;
    return option;
  }));
  if (items.some((item) => String(item.id) === selected)) select.value = selected;
}

function render() {
  const ingredients = new Map(data.ingredients.map((item) => [item.id, item]));
  const dishes = $("#dishes");
  dishes.replaceChildren();
  for (const dish of data.dishes) {
    const card = element("article", undefined, "card");
    card.append(element("h3", dish.name),
      element("p", `${dish.meal_slots.join(" · ").replaceAll("_", " ")} | ${dish.diet_type.replaceAll("_", " ")}`),
      element("p", `${dish.base_servings} base servings${dish.tags.length ? " · " + dish.tags.join(", ") : ""}`));
    const recipe = data.dish_ingredients.filter((item) => item.dish_id === dish.id);
    const list = element("ul");
    for (const item of recipe) {
      const ingredient = ingredients.get(item.ingredient_id);
      list.append(element("li", `${ingredient.name}: ${item.quantity_per_serving} ${ingredient.unit} per serving${item.age_scaling_factor === null ? "" : ` (age factor ${item.age_scaling_factor})`}`));
    }
    card.append(recipe.length ? list : element("p", "No recipe ingredients yet."));
    dishes.append(card);
  }
  const pantry = $("#ingredients");
  pantry.replaceChildren();
  for (const item of data.ingredients) {
    const card = element("article", undefined, "card");
    card.append(element("h3", item.name));
    const form = element("form");
    for (const [name, title, value, min, max] of [
      ["available_quantity", `Available (${item.unit})`, item.available_quantity, "0", ""],
      ["initial_quantity", `Initial (${item.unit})`, item.initial_quantity, "0.01", ""],
      ["reorder_threshold_ratio", "Reorder ratio", item.reorder_threshold_ratio, "0", "1"]
    ]) {
      const label = element("label", title);
      const input = element("input");
      Object.assign(input, {name, type: "number", value, min, max, step: "any", required: true});
      label.append(input);
      form.append(label);
    }
    const button = element("button", "Update stock");
    form.append(button);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const fields = new FormData(form);
      save(`/api/ingredients/${item.id}`, "PATCH", Object.fromEntries([...fields].map(([key, value]) => [key, Number(value)])));
    });
    card.append(form);
    pantry.append(card);
  }
  const replenishments = $("#replenishments");
  replenishments.replaceChildren();
  const pending = data.replenishment_list.filter((item) => item.status === "PENDING");
  if (!pending.length) replenishments.append(element("p", "No pending items."));
  for (const item of pending) {
    const row = element("div", undefined, "replenishment");
    row.append(element("span", `${ingredients.get(item.ingredient_id).name} · ${item.percent_consumed.toFixed(1)}% consumed · ${new Date(item.triggered_at).toLocaleString()}`));
    const button = element("button", "Mark added");
    button.addEventListener("click", () => save(`/api/replenishment_list/${item.id}`, "PATCH", {status: "ADDED"}));
    row.append(button);
    replenishments.append(row);
  }
  const members = $("#members");
  members.replaceChildren();
  for (const item of data.family_members) {
    const card = element("article", undefined, "card");
    card.append(element("h3", item.name), element("p", `Age ${item.age} · Portion multiplier ${item.portion_multiplier}`));
    members.append(card);
  }
  options('#recipe-form select[name="dish_id"]', data.dishes);
  options('#recipe-form select[name="ingredient_id"]', data.ingredients);
}

async function save(path, method, body, form) {
  try {
    await request(path, method, body);
    if (form) form.reset();
    await refresh();
    message.textContent = "Saved.";
  } catch (error) {
    message.textContent = error.message;
  }
}

function handleForm(selector, resource, build) {
  const form = $(selector);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const fields = new FormData(form);
    save(`/api/${resource}`, "POST", build(fields), form);
  });
}

handleForm("#dish-form", "dishes", (f) => ({
  name: f.get("name"), meal_slots: f.getAll("meal_slots"), diet_type: f.get("diet_type"),
  tags: f.get("tags").split(",").map((tag) => tag.trim()).filter(Boolean),
  base_servings: Number(f.get("base_servings"))
}));
handleForm("#ingredient-form", "ingredients", (f) => ({
  name: f.get("name"), unit: f.get("unit"), initial_quantity: Number(f.get("initial_quantity")),
  available_quantity: Number(f.get("available_quantity")), reorder_threshold_ratio: Number(f.get("reorder_threshold_ratio"))
}));
handleForm("#recipe-form", "dish_ingredients", (f) => ({
  dish_id: Number(f.get("dish_id")), ingredient_id: Number(f.get("ingredient_id")),
  quantity_per_serving: Number(f.get("quantity_per_serving")),
  age_scaling_factor: f.get("age_scaling_factor") ? Number(f.get("age_scaling_factor")) : null
}));
handleForm("#family-form", "family_members", (f) => {
  const member = {name: f.get("name"), age: Number(f.get("age"))};
  if (f.get("portion_multiplier")) member.portion_multiplier = Number(f.get("portion_multiplier"));
  return member;
});

refresh().catch((error) => { message.textContent = error.message; });
