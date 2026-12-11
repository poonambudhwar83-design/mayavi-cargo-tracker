import { activity, amount, label, meals, metrics, portion, scale, sum, units, vector } from './model.mjs';

export function profileData(body) {
  if (!Object.hasOwn(activity, body.activity)) throw new Error('Select an activity level.');
  if (!['unspecified', 'female', 'male'].includes(body.formula)) throw new Error('Choose a BMR formula option.');
  return {
    age: amount(body.age, 1, 125), height: amount(body.height, 50, 275),
    currentWeight: amount(body.currentWeight, 10, 700), targetWeight: amount(body.targetWeight, 10, 700),
    formula: body.formula, activity: body.activity, clinicianApproved: body.clinicianApproved === true,
    targets: vector(body.targets), waterTarget: body.waterTarget ? amount(body.waterTarget, 1, 20000) : null,
  };
}
function list(items) {
  if (!Array.isArray(items) || !items.length || items.length > 30) throw new Error('Add between 1 and 30 foods.');
  return items;
}
function resolve(item, foods) {
  const food = foods.find(food => food.id === item?.foodId);
  if (!food) throw new Error('Select a food from the catalogue for each row.');
  return {
    foodId: food.id, name: food.name, quantity: amount(item.quantity, .01, 20000), unit: item.unit,
    values: portion(food, item.quantity, item.unit), source: food.source,
  };
}
export const estimatedMacros = ['calories', 'protein', 'carbs', 'fat'];

export function estimatedFood(item) {
  const quantity = amount(item.quantity, .01, 20000);
  const limits = { calories: 900, protein: 100, carbs: 100, fat: 100 };
  const values = vector(Object.fromEntries(estimatedMacros.map(key =>
    [key, amount(item.estimatedValues?.[key], 0, limits[key])])));
  return {
    foodId: '', name: label(item.name), quantity, unit: 'g', estimatedValues: values,
    values: scale(values, quantity / 100), source: 'AI nutrition estimate',
  };
}

export function recordData(kind, body, foods, existing) {
  if (kind === 'meal') {
    if (!meals.includes(body.meal)) throw new Error('Choose a meal.');
    return { meal: body.meal, items: list(body.items).map(item => {
      if (item?.estimatedValues) return estimatedFood(item);
      const snapshot = existing?.data.items.find(old => old.foodId === item?.foodId &&
        old.unit === item.unit && old.quantity === Number(item.quantity));
      return snapshot || resolve(item, foods);
    }) };
  }
  if (kind === 'food') {
    const recipe = body.ingredients != null;
    const ingredients = recipe ? list(body.ingredients).map(item => resolve(item, foods)) : null;
    const yieldGrams = recipe ? amount(body.yieldGrams, 1, 100000) : null;
    const totals = ingredients && sum(ingredients.map(item => item.values));
    if (ingredients) for (const key of Object.keys(totals)) {
      if (ingredients.some(item => item.values[key] == null)) totals[key] = null;
    }
    const values = recipe ? scale(totals, 100 / yieldGrams) : vector(body.values);
    if (values.calories == null) throw new Error('Calories are required for custom food and each recipe ingredient.');
    const portions = Object.fromEntries(units.filter(unit => unit !== 'g' && body.portions?.[unit])
      .map(unit => [unit, amount(body.portions[unit], .01, 20000)]));
    return {
      name: label(body.name), hindi: body.hindi ? label(body.hindi) : '', portions, values,
      source: recipe ? 'Homemade recipe estimate' : 'Personal food estimate', ingredients, yieldGrams,
    };
  }
  if (Object.hasOwn(metrics, kind)) {
    const maximum = { water: 20000, steps: 200000, weight: 700 }[kind] || 1440;
    const value = amount(body.value, kind === 'weight' ? 10 : 1, maximum);
    if (kind === 'steps' && !Number.isInteger(value)) throw new Error('Enter a whole number of steps.');
    return { value };
  }
  throw new Error('Choose a supported record type.');
}
