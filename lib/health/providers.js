import { nutrients } from './model.mjs';

export async function usdaSearch(query) {
  const key = process.env.USDA_FDC_API_KEY;
  if (!key) throw new Error('USDA food search requires USDA_FDC_API_KEY.');
  const url = new URL('https://api.nal.usda.gov/fdc/v1/foods/search');
  url.search = new URLSearchParams({ api_key: key, query, dataType: 'SR Legacy', pageSize: '12' });
  const response = await fetch(url, { signal: AbortSignal.timeout(12000), cache: 'no-store' });
  if (!response.ok) throw new Error('USDA search is temporarily unavailable.');
  const result = await response.json();
  const numbers = [208, 203, 205, 204, 291, 269, 307, 301, 303];
  return (result.foods || []).map(food => ({
    name: food.description,
    source: 'USDA FoodData Central · ' + food.fdcId,
    url: 'https://fdc.nal.usda.gov/food-details/' + food.fdcId + '/nutrients',
    values: Object.fromEntries(Object.keys(nutrients).map((name, index) =>
      [name, food.foodNutrients?.find(n => Number(n.nutrientNumber) === numbers[index])?.value ?? null])),
  }));
}

export async function recognizeMeal(text, image) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('AI photo recognition requires OPENAI_API_KEY. Text entry can use catalogue matching.');
  if (image && (typeof image !== 'string' || image.length > 3900000 ||
    !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image))) throw new Error('Choose a JPEG, PNG or WebP photo under 2.8 MB.');
  const content = [{ type: 'text', text: text || 'Identify the visible foods and estimate portions.' }];
  if (image) content.push({ type: 'image_url', image_url: { url: image } });
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST', signal: AbortSignal.timeout(25000),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.MAYAVI_HEALTH_AI_MODEL || 'gpt-4o-mini',
      response_format: { type: 'json_object' }, max_completion_tokens: 600,
      messages: [
        { role: 'system', content: 'Identify food names and approximate quantities only. Use English or Hindi common names. Return JSON with the key meal as a comma-separated string like "2 roti, 1 katori dal, 1 cup chai". Use g, ml, cup, katori, bowl, spoon or pieces. If no food is evident return an empty meal string. Never make up nutrient figures.' },
        { role: 'user', content },
      ],
    }),
  });
  if (!response.ok) throw new Error('AI recognition is temporarily unavailable.');
  const responseBody = await response.json();
  const meal = JSON.parse(responseBody.choices?.[0]?.message?.content || '{}').meal;
  return typeof meal === 'string' ? meal.slice(0, 1200) : '';
}
