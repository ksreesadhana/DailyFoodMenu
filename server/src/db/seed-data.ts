import type { DietType, MealSlot, Unit } from '../domain/constants.ts';

export interface SeedIngredient {
  name: string;
  unit: Unit;
  initial: number;
  available: number;
  /** Omit to use the schema default (0.15). */
  reorderThresholdRatio?: number;
}

/** [ingredient name, quantity per adult serving, optional kids/seniors factor] */
export type SeedRecipeLine = [name: string, quantityPerServing: number, ageScalingFactor?: number];

export interface SeedDish {
  name: string;
  mealSlots: MealSlot[];
  dietType: DietType;
  tags: string[];
  baseServings: number;
  ingredients: SeedRecipeLine[];
}

export interface SeedFamilyMember {
  name: string;
  age: number;
  /** Omit to derive from the age group. */
  portionMultiplier?: number;
}

// A few items are deliberately running low so the replenishment list
// has entries right after seeding.
export const INGREDIENTS: SeedIngredient[] = [
  // Grains, flours, pulses
  { name: 'Basmati Rice', unit: 'g', initial: 5000, available: 3200 },
  { name: 'Whole Wheat Atta', unit: 'g', initial: 5000, available: 2100 },
  { name: 'Toor Dal', unit: 'g', initial: 2000, available: 900 },
  { name: 'Moong Dal', unit: 'g', initial: 1000, available: 120 },
  { name: 'Chickpeas', unit: 'g', initial: 1000, available: 650 },
  { name: 'Rajma', unit: 'g', initial: 1000, available: 800 },
  { name: 'Poha', unit: 'g', initial: 1000, available: 400 },
  { name: 'Rava', unit: 'g', initial: 1000, available: 700 },
  { name: 'Idli Dosa Batter', unit: 'g', initial: 2000, available: 1500, reorderThresholdRatio: 0.25 },
  { name: 'Rolled Oats', unit: 'g', initial: 1000, available: 140 },
  { name: 'Bread Slices', unit: 'pcs', initial: 20, available: 12, reorderThresholdRatio: 0.2 },
  // Dairy and eggs
  { name: 'Paneer', unit: 'g', initial: 800, available: 100, reorderThresholdRatio: 0.25 },
  { name: 'Eggs', unit: 'pcs', initial: 30, available: 18, reorderThresholdRatio: 0.2 },
  { name: 'Milk', unit: 'ml', initial: 4000, available: 2500, reorderThresholdRatio: 0.25 },
  { name: 'Curd', unit: 'g', initial: 2000, available: 1200 },
  { name: 'Ghee', unit: 'g', initial: 500, available: 300 },
  { name: 'Butter', unit: 'g', initial: 500, available: 350 },
  { name: 'Cooking Oil', unit: 'ml', initial: 2000, available: 1100 },
  // Vegetables and fruit
  { name: 'Onion', unit: 'g', initial: 3000, available: 1800 },
  { name: 'Tomato', unit: 'g', initial: 2000, available: 250 },
  { name: 'Potato', unit: 'g', initial: 3000, available: 2000 },
  { name: 'Spinach', unit: 'g', initial: 1000, available: 500 },
  { name: 'Mixed Vegetables', unit: 'g', initial: 2000, available: 1300 },
  { name: 'Green Chilli', unit: 'g', initial: 200, available: 90 },
  { name: 'Coriander Leaves', unit: 'g', initial: 200, available: 80 },
  { name: 'Ginger Garlic Paste', unit: 'g', initial: 300, available: 160 },
  { name: 'Cucumber', unit: 'pcs', initial: 10, available: 6 },
  { name: 'Lemon', unit: 'pcs', initial: 12, available: 7 },
  { name: 'Banana', unit: 'pcs', initial: 12, available: 8 },
  // Protein
  { name: 'Chicken', unit: 'g', initial: 2000, available: 1500, reorderThresholdRatio: 0.25 },
  { name: 'Moong Sprouts', unit: 'g', initial: 500, available: 350 },
  // Nuts and snacks
  { name: 'Peanuts', unit: 'g', initial: 500, available: 300 },
  { name: 'Almonds', unit: 'g', initial: 500, available: 60 },
  { name: 'Makhana', unit: 'g', initial: 300, available: 200 },
  // Spices and staples
  { name: 'Mustard Seeds', unit: 'g', initial: 200, available: 150 },
  { name: 'Cumin Seeds', unit: 'g', initial: 200, available: 100 },
  { name: 'Turmeric Powder', unit: 'g', initial: 200, available: 120 },
  { name: 'Red Chilli Powder', unit: 'g', initial: 200, available: 110 },
  { name: 'Garam Masala', unit: 'g', initial: 200, available: 130 },
  { name: 'Tea Leaves', unit: 'g', initial: 500, available: 300 },
  { name: 'Sugar', unit: 'g', initial: 2000, available: 1400 },
];

export const DISHES: SeedDish[] = [
  // ---------- Breakfast ----------
  {
    name: 'Kanda Poha',
    mealSlots: ['BF', 'MID_DAY_SNACK'],
    dietType: 'REGULAR',
    tags: ['VEGETARIAN', 'QUICK'],
    baseServings: 4,
    ingredients: [
      ['Poha', 60],
      ['Onion', 30],
      ['Potato', 30],
      ['Peanuts', 10],
      ['Cooking Oil', 5],
      ['Mustard Seeds', 1],
      ['Turmeric Powder', 0.5],
      ['Green Chilli', 2, 0.5],
      ['Lemon', 0.25],
      ['Coriander Leaves', 3],
    ],
  },
  {
    name: 'Rava Upma',
    mealSlots: ['BF'],
    dietType: 'REGULAR',
    tags: ['VEGETARIAN', 'QUICK'],
    baseServings: 4,
    ingredients: [
      ['Rava', 60],
      ['Onion', 25],
      ['Mixed Vegetables', 30],
      ['Cooking Oil', 5],
      ['Ghee', 3],
      ['Mustard Seeds', 1],
      ['Green Chilli', 2, 0.5],
    ],
  },
  {
    name: 'Idli Sambar',
    mealSlots: ['BF', 'DINNER'],
    dietType: 'REGULAR',
    tags: ['VEGETARIAN', 'LIGHT'],
    baseServings: 4,
    ingredients: [
      ['Idli Dosa Batter', 150],
      ['Toor Dal', 30],
      ['Mixed Vegetables', 40],
      ['Tomato', 20],
      ['Onion', 20],
      ['Cooking Oil', 3],
      ['Mustard Seeds', 1],
      ['Red Chilli Powder', 1, 0.5],
    ],
  },
  {
    name: 'Masala Dosa',
    mealSlots: ['BF', 'DINNER'],
    dietType: 'REGULAR',
    tags: ['VEGETARIAN'],
    baseServings: 4,
    ingredients: [
      ['Idli Dosa Batter', 160],
      ['Potato', 80],
      ['Onion', 30],
      ['Cooking Oil', 8],
      ['Mustard Seeds', 1],
      ['Turmeric Powder', 0.5],
      ['Green Chilli', 2, 0.5],
    ],
  },
  {
    name: 'Aloo Paratha with Curd',
    mealSlots: ['BF', 'LUNCH'],
    dietType: 'REGULAR',
    tags: ['VEGETARIAN'],
    baseServings: 4,
    ingredients: [
      ['Whole Wheat Atta', 80],
      ['Potato', 100],
      ['Ghee', 8],
      ['Curd', 75],
      ['Green Chilli', 2, 0.5],
      ['Coriander Leaves', 3],
    ],
  },
  {
    name: 'Masala Omelette',
    mealSlots: ['BF', 'MID_DAY_SNACK'],
    dietType: 'HEALTH_CONSCIOUS',
    tags: ['EGG', 'HIGH_PROTEIN', 'NO_CARBS', 'KETO', 'QUICK'],
    baseServings: 2,
    ingredients: [
      ['Eggs', 2],
      ['Onion', 20],
      ['Tomato', 20],
      ['Butter', 5],
      ['Green Chilli', 2, 0.5],
      ['Coriander Leaves', 2],
    ],
  },
  {
    name: 'Vegetable Oats Porridge',
    mealSlots: ['BF'],
    dietType: 'HEALTH_CONSCIOUS',
    tags: ['VEGETARIAN', 'HIGH_FIBER', 'LIGHT'],
    baseServings: 2,
    ingredients: [
      ['Rolled Oats', 50],
      ['Mixed Vegetables', 40],
      ['Onion', 15],
      ['Cooking Oil', 3],
      ['Cumin Seeds', 1],
    ],
  },
  {
    name: 'Moong Dal Chilla',
    mealSlots: ['BF', 'MID_DAY_SNACK'],
    dietType: 'HEALTH_CONSCIOUS',
    tags: ['VEGETARIAN', 'HIGH_PROTEIN'],
    baseServings: 4,
    ingredients: [
      ['Moong Dal', 60],
      ['Onion', 20],
      ['Ginger Garlic Paste', 3],
      ['Cooking Oil', 4],
      ['Green Chilli', 2, 0.5],
      ['Coriander Leaves', 3],
    ],
  },
  {
    name: 'Paneer Bhurji',
    mealSlots: ['BF', 'DINNER'],
    dietType: 'HEALTH_CONSCIOUS',
    tags: ['PANEER', 'VEGETARIAN', 'HIGH_PROTEIN', 'NO_CARBS', 'KETO'],
    baseServings: 4,
    ingredients: [
      ['Paneer', 100],
      ['Onion', 30],
      ['Tomato', 30],
      ['Cooking Oil', 5],
      ['Turmeric Powder', 0.5],
      ['Red Chilli Powder', 1, 0.5],
      ['Coriander Leaves', 3],
    ],
  },

  // ---------- Lunch ----------
  {
    name: 'Dal Tadka with Rice',
    mealSlots: ['LUNCH', 'DINNER'],
    dietType: 'REGULAR',
    tags: ['VEGETARIAN'],
    baseServings: 4,
    ingredients: [
      ['Toor Dal', 50],
      ['Basmati Rice', 75],
      ['Tomato', 30],
      ['Onion', 20],
      ['Ghee', 5],
      ['Ginger Garlic Paste', 3],
      ['Cumin Seeds', 1],
      ['Turmeric Powder', 0.5],
      ['Red Chilli Powder', 1, 0.5],
    ],
  },
  {
    name: 'Rajma Chawal',
    mealSlots: ['LUNCH'],
    dietType: 'REGULAR',
    tags: ['VEGETARIAN', 'HIGH_PROTEIN'],
    baseServings: 4,
    ingredients: [
      ['Rajma', 60],
      ['Basmati Rice', 75],
      ['Onion', 40],
      ['Tomato', 50],
      ['Cooking Oil', 6],
      ['Ginger Garlic Paste', 5],
      ['Garam Masala', 2, 0.5],
      ['Red Chilli Powder', 1, 0.5],
    ],
  },
  {
    name: 'Chole with Roti',
    mealSlots: ['LUNCH', 'DINNER'],
    dietType: 'REGULAR',
    tags: ['VEGETARIAN', 'HIGH_PROTEIN'],
    baseServings: 4,
    ingredients: [
      ['Chickpeas', 60],
      ['Whole Wheat Atta', 60],
      ['Onion', 40],
      ['Tomato', 50],
      ['Cooking Oil', 6],
      ['Ginger Garlic Paste', 5],
      ['Garam Masala', 2, 0.5],
    ],
  },
  {
    name: 'Palak Paneer with Roti',
    mealSlots: ['LUNCH', 'DINNER'],
    dietType: 'REGULAR',
    tags: ['PANEER', 'VEGETARIAN', 'HIGH_PROTEIN'],
    baseServings: 4,
    ingredients: [
      ['Spinach', 120],
      ['Paneer', 75],
      ['Whole Wheat Atta', 60],
      ['Onion', 30],
      ['Tomato', 30],
      ['Cooking Oil', 5],
      ['Ginger Garlic Paste', 4],
      ['Garam Masala', 1, 0.5],
    ],
  },
  {
    name: 'Vegetable Pulao with Raita',
    mealSlots: ['LUNCH'],
    dietType: 'REGULAR',
    tags: ['VEGETARIAN'],
    baseServings: 4,
    ingredients: [
      ['Basmati Rice', 80],
      ['Mixed Vegetables', 60],
      ['Onion', 25],
      ['Ghee', 6],
      ['Cumin Seeds', 1],
      ['Garam Masala', 1, 0.5],
      ['Curd', 75],
      ['Cucumber', 0.25],
    ],
  },
  {
    name: 'Chicken Curry with Rice',
    mealSlots: ['LUNCH', 'DINNER'],
    dietType: 'REGULAR',
    tags: ['NON_VEG', 'HIGH_PROTEIN'],
    baseServings: 4,
    ingredients: [
      ['Chicken', 150],
      ['Basmati Rice', 75],
      ['Onion', 50],
      ['Tomato', 50],
      ['Cooking Oil', 8],
      ['Ginger Garlic Paste', 6],
      ['Garam Masala', 2, 0.5],
      ['Red Chilli Powder', 1.5, 0.5],
      ['Turmeric Powder', 0.5],
    ],
  },
  {
    name: 'Egg Curry with Roti',
    mealSlots: ['LUNCH', 'DINNER'],
    dietType: 'REGULAR',
    tags: ['EGG', 'HIGH_PROTEIN'],
    baseServings: 4,
    ingredients: [
      ['Eggs', 2],
      ['Whole Wheat Atta', 60],
      ['Onion', 40],
      ['Tomato', 50],
      ['Cooking Oil', 6],
      ['Ginger Garlic Paste', 4],
      ['Red Chilli Powder', 1, 0.5],
      ['Garam Masala', 1, 0.5],
    ],
  },
  {
    name: 'Curd Rice',
    mealSlots: ['LUNCH', 'DINNER'],
    dietType: 'REGULAR',
    tags: ['VEGETARIAN', 'LIGHT', 'QUICK'],
    baseServings: 4,
    ingredients: [
      ['Basmati Rice', 70],
      ['Curd', 150],
      ['Milk', 30],
      ['Cooking Oil', 3],
      ['Mustard Seeds', 1],
      ['Green Chilli', 1, 0.5],
    ],
  },

  // Sides: the SIDE tag marks accompaniments the menu generator pairs with a main dish
  {
    name: 'Cucumber Raita',
    mealSlots: ['LUNCH', 'DINNER'],
    dietType: 'REGULAR',
    tags: ['VEGETARIAN', 'SIDE', 'QUICK'],
    baseServings: 4,
    ingredients: [
      ['Curd', 100],
      ['Cucumber', 0.25],
      ['Cumin Seeds', 0.5],
    ],
  },
  {
    name: 'Kachumber Salad',
    mealSlots: ['LUNCH', 'DINNER'],
    dietType: 'HEALTH_CONSCIOUS',
    tags: ['VEGETARIAN', 'SIDE', 'LIGHT', 'NO_CARBS'],
    baseServings: 4,
    ingredients: [
      ['Cucumber', 0.5],
      ['Onion', 20],
      ['Tomato', 30],
      ['Lemon', 0.25],
      ['Coriander Leaves', 2],
    ],
  },

  // ---------- Dinner ----------
  {
    name: 'Moong Dal Khichdi',
    mealSlots: ['DINNER', 'LUNCH'],
    dietType: 'HEALTH_CONSCIOUS',
    tags: ['VEGETARIAN', 'LIGHT'],
    baseServings: 4,
    ingredients: [
      ['Basmati Rice', 50],
      ['Moong Dal', 40],
      ['Mixed Vegetables', 30],
      ['Ghee', 5],
      ['Cumin Seeds', 1],
      ['Turmeric Powder', 0.5],
    ],
  },
  {
    name: 'Mixed Veg Sabzi with Roti',
    mealSlots: ['DINNER', 'LUNCH'],
    dietType: 'REGULAR',
    tags: ['VEGETARIAN'],
    baseServings: 4,
    ingredients: [
      ['Mixed Vegetables', 150],
      ['Whole Wheat Atta', 60],
      ['Onion', 30],
      ['Tomato', 30],
      ['Cooking Oil', 6],
      ['Turmeric Powder', 0.5],
      ['Red Chilli Powder', 1, 0.5],
    ],
  },
  {
    name: 'Grilled Paneer Salad',
    mealSlots: ['DINNER', 'LUNCH'],
    dietType: 'HEALTH_CONSCIOUS',
    tags: ['PANEER', 'VEGETARIAN', 'HIGH_PROTEIN', 'NO_CARBS', 'KETO'],
    baseServings: 2,
    ingredients: [
      ['Paneer', 120],
      ['Cucumber', 0.5],
      ['Tomato', 40],
      ['Onion', 20],
      ['Cooking Oil', 5],
      ['Lemon', 0.25],
    ],
  },
  {
    name: 'Grilled Chicken with Sauteed Vegetables',
    mealSlots: ['DINNER'],
    dietType: 'HEALTH_CONSCIOUS',
    tags: ['NON_VEG', 'HIGH_PROTEIN', 'NO_CARBS', 'KETO'],
    baseServings: 2,
    ingredients: [
      ['Chicken', 180],
      ['Mixed Vegetables', 100],
      ['Butter', 8],
      ['Ginger Garlic Paste', 4],
      ['Lemon', 0.25],
    ],
  },
  {
    name: 'Egg Bhurji',
    mealSlots: ['DINNER', 'BF'],
    dietType: 'HEALTH_CONSCIOUS',
    tags: ['EGG', 'HIGH_PROTEIN', 'NO_CARBS', 'KETO', 'QUICK'],
    baseServings: 2,
    ingredients: [
      ['Eggs', 3],
      ['Onion', 30],
      ['Tomato', 30],
      ['Butter', 6],
      ['Green Chilli', 2, 0.5],
      ['Coriander Leaves', 3],
    ],
  },

  // ---------- Mid-day snacks ----------
  {
    name: 'Sprouts Chaat',
    mealSlots: ['MID_DAY_SNACK'],
    dietType: 'HEALTH_CONSCIOUS',
    tags: ['VEGETARIAN', 'HIGH_PROTEIN', 'HIGH_FIBER'],
    baseServings: 2,
    ingredients: [
      ['Moong Sprouts', 80],
      ['Onion', 15],
      ['Tomato', 20],
      ['Cucumber', 0.25],
      ['Lemon', 0.25],
      ['Coriander Leaves', 2],
    ],
  },
  {
    name: 'Roasted Makhana',
    mealSlots: ['MID_DAY_SNACK'],
    dietType: 'HEALTH_CONSCIOUS',
    tags: ['VEGETARIAN', 'LIGHT', 'QUICK'],
    baseServings: 2,
    ingredients: [
      ['Makhana', 25],
      ['Ghee', 3],
    ],
  },
  {
    name: 'Paneer Tikka',
    mealSlots: ['MID_DAY_SNACK', 'DINNER'],
    dietType: 'HEALTH_CONSCIOUS',
    tags: ['PANEER', 'VEGETARIAN', 'HIGH_PROTEIN', 'NO_CARBS', 'KETO'],
    baseServings: 4,
    ingredients: [
      ['Paneer', 120],
      ['Curd', 30],
      ['Ginger Garlic Paste', 4],
      ['Cooking Oil', 4],
      ['Red Chilli Powder', 1, 0.5],
      ['Garam Masala', 1, 0.5],
      ['Lemon', 0.25],
    ],
  },
  {
    name: 'Bread Omelette',
    mealSlots: ['MID_DAY_SNACK', 'BF'],
    dietType: 'REGULAR',
    tags: ['EGG', 'HIGH_PROTEIN', 'QUICK'],
    baseServings: 2,
    ingredients: [
      ['Eggs', 2],
      ['Bread Slices', 2],
      ['Butter', 6],
      ['Onion', 15],
      ['Green Chilli', 1, 0.5],
    ],
  },
  {
    name: 'Banana Almond Smoothie',
    mealSlots: ['MID_DAY_SNACK', 'BF'],
    dietType: 'HEALTH_CONSCIOUS',
    tags: ['VEGETARIAN', 'QUICK'],
    baseServings: 2,
    ingredients: [
      ['Banana', 1],
      ['Milk', 200],
      ['Almonds', 10],
    ],
  },
  {
    name: 'Masala Chai',
    mealSlots: ['MID_DAY_SNACK', 'BF'],
    dietType: 'REGULAR',
    tags: ['VEGETARIAN', 'QUICK'],
    baseServings: 4,
    ingredients: [
      ['Milk', 100],
      ['Tea Leaves', 3, 0.5],
      ['Sugar', 8],
    ],
  },
];

export const FAMILY_MEMBERS: SeedFamilyMember[] = [
  { name: 'Arjun', age: 38, portionMultiplier: 1.25 }, // configured: bigger appetite
  { name: 'Meera', age: 35 },
  { name: 'Kabir', age: 15 },
  { name: 'Anaya', age: 4 },
  { name: 'Savitri', age: 68 },
];
