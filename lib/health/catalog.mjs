import { nutrients } from './model.mjs';
// Starter values are approximate cooked-food and ingredient references per 100 g.
// Household portions are editable estimates. Null means no reliable value supplied.
const rows = [
  ['roti', 'Roti', 'रोटी', 'chapati,phulka,चपाती', 30, [297,9,46,7,5,2,298,46,2.7]],
  ['dal', 'Cooked dal', 'दाल', 'dal,lentils,दाल', 150, [116,9,20,0.4,7.9,1.8,2,19,3.3]],
  ['chai', 'Milk chai with sugar', 'चाय', 'chai,tea,चाय', 150, [45,1.1,7,1.3,0,6.8,16,42,0.1]],
  ['rice', 'Cooked white rice', 'चावल', 'rice,bhaat,भात', 150, [130,2.7,28,0.3,0.4,0.1,1,10,0.2]],
  ['chana', 'Cooked chickpeas', 'चना', 'chana,chole,छोले', 150, [164,8.9,27,2.6,7.6,4.8,7,49,2.9]],
  ['rajma', 'Cooked kidney beans', 'राजमा', 'rajma,beans', 150, [127,8.7,23,0.5,6.4,0.3,1,28,2.9]],
  ['paneer', 'Paneer', 'पनीर', 'paneer,cottage cheese', 20, [265,18,3,21,0,2,25,480,0.2]],
  ['curd', 'Plain dahi', 'दही', 'dahi,curd,yogurt', 150, [61,3.5,4.7,3.3,0,4.7,46,121,0.1]],
  ['milk', 'Whole milk', 'दूध', 'milk,doodh', 250, [61,3.2,4.8,3.3,0,4.8,43,113,0]],
  ['poha', 'Cooked poha', 'पोहा', 'poha,flattened rice', 150, [130,2.5,23,3,1.5,null,null,null,null]],
  ['idli', 'Idli', 'इडली', 'idli', 40, [145,4.5,29,0.6,1.4,null,null,null,null]],
  ['dosa', 'Plain dosa', 'डोसा', 'dosa', 80, [180,4,28,5.5,1.5,null,null,null,null]],
  ['khichdi', 'Moong dal khichdi', 'खिचड़ी', 'khichdi', 150, [115,4.5,18,2.6,2.1,null,null,null,null]],
  ['sabzi', 'Mixed vegetable sabzi', 'सब्ज़ी', 'sabzi,sabji,सब्जी', 150, [78,2.5,10,3.2,3,null,null,null,null]],
  ['banana', 'Banana', 'केला', 'banana,kela', 118, [89,1.1,22.8,0.3,2.6,12.2,1,5,0.3]],
  ['apple', 'Apple', 'सेब', 'apple,seb', 182, [52,0.3,13.8,0.2,2.4,10.4,1,6,0.1]],
  ['oil', 'Vegetable oil', 'तेल', 'oil,tel', 0, [884,0,0,100,0,0,0,0,0]],
  ['ghee', 'Ghee', 'घी', 'ghee,clarified butter', 0, [900,0,0,100,0,0,0,0,0]],
  ['sugar', 'Sugar', 'चीनी', 'sugar,chini', 0, [387,0,100,0,0,100,1,1,0]],
  ['atta', 'Whole wheat atta', 'आटा', 'atta,wheat flour', 0, [340,13.2,72,2.5,10.7,0.4,2,34,3.6]],
  ['potato', 'Boiled potato', 'आलू', 'potato,aloo', 136, [87,1.9,20,0.1,1.8,0.9,4,5,0.3]],
  ['palak', 'Cooked spinach', 'पालक', 'palak,spinach', 150, [23,3,3.8,0.3,2.4,0.4,70,136,3.6]],
  ['sambar', 'Sambar', 'सांभर', 'sambar,sambhar', 150, [60,3,9,1.5,2.4,null,null,null,null]],
  ['upma', 'Vegetable upma', 'उपमा', 'upma', 150, [126,3,20,4,2,null,null,null,null]],
  ['paratha', 'Plain paratha', 'पराठा', 'paratha,parantha', 65, [310,7,44,12,4,null,null,null,null]],
];
// USDA FoodData Central SR Legacy (public domain) records, per 100 g.
const usda = {
  dal: {"id":172421,"name":"Lentils, mature seeds, cooked, boiled, without salt","values":[116,9.02,20.1,0.38,7.9,1.8,2,19,3.33]},
  rice: {"id":169757,"name":"Rice, white, long-grain, regular, unenriched, cooked without salt","values":[130,2.69,28.2,0.28,0.4,0.05,1,10,0.2]},
  chana: {"id":173757,"name":"Chickpeas (garbanzo beans, bengal gram), mature seeds, cooked, boiled, without salt","values":[164,8.86,27.4,2.59,7.6,4.8,7,49,2.89]},
  rajma: {"id":175194,"name":"Beans, kidney, red, mature seeds, cooked, boiled, without salt","values":[127,8.67,22.8,0.5,7.4,0.32,2,28,2.94]},
  curd: {"id":171284,"name":"Yogurt, plain, whole milk","values":[61,3.47,4.66,3.25,0,4.66,46,121,0.05]},
  milk: {"id":172217,"name":"Milk, whole, 3.25% milkfat, without added vitamin A and vitamin D","values":[61,3.15,4.78,3.27,0,5.05,43,113,0.03]},
  banana: {"id":173944,"name":"Bananas, raw","values":[89,1.09,22.8,0.33,2.6,12.2,1,5,0.26]},
  apple: {"id":168202,"name":"Apples, raw, golden delicious, with skin","values":[57,0.28,13.6,0.15,2.4,10,2,6,0.13]},
  sugar: {"id":169655,"name":"Sugars, granulated","values":[387,0,100,0,0,99.8,1,1,0.05]},
  atta: {"id":168944,"name":"Wheat flour, whole-grain, soft wheat","values":[332,9.61,74.5,1.95,13.1,1.02,3,33,3.71]},
  palak: {"id":168463,"name":"Spinach, cooked, boiled, drained, without salt","values":[23,2.97,3.75,0.26,2.4,0.43,70,136,3.57]},
};
const liquids = { chai: 1, milk: 1.03, oil: .92, ghee: .91, sambar: 1 };
const pieces = new Set(['roti', 'paneer', 'idli', 'dosa', 'banana', 'apple', 'potato', 'paratha']);
export const catalog = rows.map(([id, name, hindi, aliases, serving, values]) => ({
  id, name, hindi, aliases: aliases.split(','),
  values: Object.fromEntries(Object.keys(nutrients).map((key, index) => [key, (usda[id]?.values || values)[index]])),
  source: usda[id] ? 'USDA FoodData Central · ' + usda[id].id : 'Mayavi starter estimate',
  sourceUrl: usda[id] ? 'https://fdc.nal.usda.gov/food-details/' + usda[id].id + '/nutrients' : null,
  referenceName: usda[id]?.name,
  portions: { katori: serving && !pieces.has(id) ? serving : 150, bowl: 220, cup: 240, spoon: id === 'sugar' ? 4 : 5,
    ...(pieces.has(id) ? { pieces: serving } : {}), ...(liquids[id] ? { ml: liquids[id] } : {}) },
}));
export const sources = [
  ['Indian Food Composition Tables (ICMR–NIN)', 'https://www.nin.res.in/ifct2017.html'],
  ['Indian Nutrient Databank', 'https://github.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-'],
  ['USDA FoodData Central', 'https://fdc.nal.usda.gov/'],
];
const normalize = value => String(value || '').normalize('NFKC').toLowerCase().trim();
export function searchFoods(query, foods) {
  const term = normalize(query);
  return foods.filter(food => [food.name, food.hindi, ...(food.aliases || [])].some(name => normalize(name).includes(term)));
}
export function parseMeal(text, foods) {
  return text.split(/[,;\n]+/).map(part => part.trim()).filter(Boolean).slice(0, 20).map(part => {
    const match = part.match(/^(\d+(?:\.\d+)?)\s*(?:(grams?|g|ml|katoris?|bowls?|cups?|spoons?|pieces?|pcs)\s+)?(.+)$/i);
    const name = (match?.[3] || part).trim();
    const food = foods.find(item => [item.name, item.hindi, ...(item.aliases || [])].some(alias => normalize(alias) === normalize(name)))
      || searchFoods(name, foods)[0];
    const requested = match?.[2]?.toLowerCase();
    const unit = requested?.startsWith('gram') ? 'g' : requested === 'pcs' || requested === 'piece' ? 'pieces' : requested?.replace(/(?<!piece)s$/, '');
    const defaultUnit = food?.portions.pieces ? 'pieces' : food?.portions.katori ? 'katori' : 'g';
    return { foodId: food?.id || '', name, quantity: Number(match?.[1] || (defaultUnit === 'g' ? 100 : 1)), unit: unit || defaultUnit };
  });
}
