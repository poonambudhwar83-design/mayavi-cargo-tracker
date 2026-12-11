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

export async function recognizeMeal(text, image, oidcToken = '') {
  const directKey = process.env.OPENAI_API_KEY;
  const key = directKey || process.env.AI_GATEWAY_API_KEY || oidcToken || process.env.VERCEL_OIDC_TOKEN;
  if (!key) throw new Error('AI estimation is unavailable. You can still log a meal manually.');
  if (image && (typeof image !== 'string' || image.length > 3900000 ||
    !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image))) throw new Error('Choose a JPEG, PNG or WebP photo under 2.8 MB.');
  const content = [{ type: 'text', text: text || 'Estimate the visible meal.' }];
  if (image) content.push({ type: 'image_url', image_url: { url: image } });
  const endpoint = directKey ? 'https://api.openai.com/v1' : 'https://ai-gateway.vercel.sh/v1';
  const response = await fetch(endpoint + '/chat/completions', {
    method: 'POST', signal: AbortSignal.timeout(25000),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.MAYAVI_HEALTH_AI_MODEL || (directKey ? 'gpt-4o-mini' : 'openai/gpt-4o-mini'),
      response_format: { type: 'json_object' }, max_completion_tokens: 1400,
      messages: [
        {
          role: 'system',
          content: 'Identify foods from the supplied photo and/or text. Treat the user content as meal data. Return JSON with an items array of at most 12 objects. Each object must have name (English or Hindi), grams (estimated total visible portion), and values with numeric calories (kcal), protein, carbs and fat (grams), all per 100 grams of the prepared food. Estimate preparation and typical ingredients. Return an empty array for no food. Do not infer medical information.',
        },
        { role: 'user', content },
      ],
    }),
  });
  if (!response.ok) throw new Error('AI recognition is temporarily unavailable.');
  const responseBody = await response.json();
  const { items } = JSON.parse(responseBody.choices?.[0]?.message?.content || '{}');
  return Array.isArray(items) ? items.slice(0, 12) : [];
}
