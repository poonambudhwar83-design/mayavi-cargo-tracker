export const meals = ['Early morning', 'Breakfast', 'Mid morning', 'Lunch', 'Mid evening', 'Night', 'Bed time',
  'Evening snacks', 'Dinner', 'Additional snacks'];
export const units = ['g', 'ml', 'katori', 'bowl', 'cup', 'spoon', 'pieces'];
export const nutrients = {
  calories: ['Calories', 'kcal'], protein: ['Protein', 'g'], carbs: ['Carbohydrates', 'g'],
  fat: ['Fat', 'g'], fibre: ['Fibre', 'g'], sugar: ['Sugar', 'g'], sodium: ['Sodium', 'mg'],
  calcium: ['Calcium', 'mg'], iron: ['Iron', 'mg'],
};
export const activity = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725, 'very active': 1.9 };
export const metrics = { water: ['Water', 'ml'], walking: ['Walking', 'min'], steps: ['Steps', 'steps'],
  yoga: ['Yoga', 'min'], exercise: ['Exercise', 'min'], weight: ['Weight', 'kg'] };
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export const dateValid = date => typeof date === 'string' && /^20\d\d-\d\d-\d\d$/.test(date) &&
  !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
export function reportDates(end, period) {
  if (!dateValid(end) || !['daily', 'weekly', 'monthly'].includes(period)) throw new Error('Choose a valid date and report period.');
  const start = new Date(end);
  if (period === 'weekly') start.setUTCDate(start.getUTCDate() - 6);
  if (period === 'monthly') start.setUTCDate(1);
  return [start.toISOString().slice(0, 10), end];
}
export function amount(value, min, max) {
  const n = Number(value);
  if (!['number', 'string'].includes(typeof value) || String(value).trim() === '' || !Number.isFinite(n) || n < min || n > max)
    throw new Error('Check the numeric values.');
  return n;
}
export function label(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 100) throw new Error('Enter a name of up to 100 characters.');
  return value.trim();
}
export function vector(values) {
  return Object.fromEntries(Object.keys(nutrients).map(key => [key, values?.[key] == null || values[key] === '' ? null : amount(values[key], 0, 1000000)]));
}
export const scale = (values, factor) => Object.fromEntries(Object.keys(nutrients).map(key => [key, values[key] == null ? null : values[key] * factor]));
export function sum(items) {
  return Object.fromEntries(Object.keys(nutrients).map(key => {
    const values = items.map(item => item[key]).filter(value => value != null);
    return [key, values.length ? values.reduce((a, b) => a + b, 0) : items.length ? null : 0];
  }));
}
export function portion(food, quantity, unit) {
  const gramsPerUnit = unit === 'g' ? 1 : food.portions[unit];
  if (!units.includes(unit) || !gramsPerUnit) throw new Error('Choose an available portion unit.');
  return scale(food.values, amount(quantity, .01, 20000) * gramsPerUnit / 100);
}
export function estimates(profile, weight = profile?.currentWeight) {
  if (!profile || !weight) return {};
  const bmi = weight / (profile.height / 100) ** 2;
  const offset = { female: -161, male: 5 }[profile.formula];
  if (offset == null || profile.age < 18) return { bmi };
  const bmr = 10 * weight + 6.25 * profile.height - 5 * profile.age + offset;
  return { bmi, bmr, tdee: bmr * activity[profile.activity] };
}
export function reportRows(records, start, end) {
  const byDate = Map.groupBy(records, record => record.date);
  const rows = [];
  for (const day = new Date(start); day <= new Date(end); day.setUTCDate(day.getUTCDate() + 1)) {
    const date = day.toISOString().slice(0, 10);
    const entries = byDate.get(date) || [];
    const food = entries.filter(r => r.kind === 'meal').flatMap(r => r.data.items);
    const totals = sum(food.map(item => item.values));
    const tracking = Object.fromEntries(Object.keys(metrics).map(key => {
      const values = entries.filter(r => r.kind === key).map(r => r.data.value);
      return [key, key === 'weight' ? values.at(-1) ?? null : values.reduce((a, b) => a + b, 0)];
    }));
    rows.push({ date, ...totals, ...tracking, incomplete: food.some(item => Object.values(item.values).includes(null)) });
  }
  return rows;
}
