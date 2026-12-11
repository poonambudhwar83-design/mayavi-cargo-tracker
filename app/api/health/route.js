import { createHash, randomUUID } from 'node:crypto';
import { catalog, parseMeal } from '../../../lib/health/catalog.mjs';
import { dateValid, meals, reportDates, reportRows, today } from '../../../lib/health/model.mjs';
import { estimatedFood, recordData, profileData } from '../../../lib/health/validation.mjs';
import { healthAccess, migrateHealth, readDays, rowFields } from '../../../lib/health/storage.js';
import { recognizeMeal, usdaSearch } from '../../../lib/health/providers.js';
import { exportReport } from '../../../lib/health/reports.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const headers = { 'Cache-Control': 'private, no-store' };
const fail = (error, status = 400) => Response.json({ error }, { status, headers });
const ok = data => Response.json(data, { headers });
const isId = id => typeof id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);

const saved = ({ sql, owner }) => sql.query(`SELECT ${rowFields} FROM mayavi_health_records
  WHERE owner=$1 AND entry_date IS NULL ORDER BY created_at, id`, [owner]);
async function readPhoto({ sql, owner }, id) {
  const [row] = await sql`SELECT photo FROM mayavi_health_records
    WHERE owner=${owner} AND id=${id}::uuid AND photo IS NOT NULL`;
  return row?.photo;
}
const foodsFrom = records => [...catalog, ...records.filter(row => row.kind === 'food').map(row => ({ ...row.data, id: row.id }))];

async function handle(request, action) {
  try {
    if (!['GET', 'HEAD'].includes(request.method)) {
      const origin = request.headers.get('origin');
      const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || new URL(request.url).host;
      if ((origin && new URL(origin).host !== host) || request.headers.get('sec-fetch-site') === 'cross-site')
        return fail('Open Mayavi Health directly to make changes.', 403);
    }
    const access = await healthAccess(request);
    if (!access) return fail('Sign in with the authorized Mayavi Health account.', 403);
    await migrateHealth(access.sql);
    return await action(access, new URL(request.url).searchParams);
  } catch {
    return fail('Mayavi Health storage is temporarily unavailable.', 503);
  }
}

export function GET(request) {
  return handle(request, async (access, params) => {
    const { sql, owner } = access;
    const photoId = params.get('photo');
    if (photoId !== null) {
      if (!isId(photoId)) return fail('Invalid record ID.');
      const photo = await readPhoto(access, photoId);
      if (!photo) return fail('Photo not found.', 404);
      const [type, base64] = photo.split(',');
      return new Response(Buffer.from(base64, 'base64'), { headers: { ...headers,
        'Content-Type': type.slice(5, -7), 'X-Content-Type-Options': 'nosniff' } });
    }
    const date = params.get('date') || today();
    const period = params.get('period') || 'daily';
    let range;
    try { range = reportDates(date, period); }
    catch (error) { return fail(error.message); }
    const query = params.get('usda');
    if (query) {
      if (query.length > 100) return fail('Use a shorter food search.');
      try { return ok({ results: await usdaSearch(query) }); }
      catch (error) { return fail(error.message, 503); }
    }
    const records = await readDays(sql, owner, ...range);
    const report = reportRows(records, ...range);
    const format = params.get('format');
    if (format) {
      if (!['pdf', 'xlsx'].includes(format)) return fail('Choose PDF or Excel.');
      const [bytes, contentType] = await exportReport(format, report, records, id => readPhoto(access, id));
      return new Response(new Uint8Array(bytes), { headers: { ...headers, 'Content-Type': contentType,
        'Content-Disposition': `attachment; filename="mayavi-health-${range[0]}-${date}.${format}"` } });
    }
    const [library, profiles, weights] = await Promise.all([
      saved(access),
      sql`SELECT data FROM mayavi_health_profiles WHERE owner=${owner}`,
      sql`SELECT data FROM mayavi_health_records WHERE owner=${owner} AND kind='weight'
        AND entry_date<=${date}::date ORDER BY entry_date DESC LIMIT 1`,
    ]);
    return ok({ records: records.filter(record => record.date === date), report, foods: foodsFrom(library),
      favourites: library.filter(row => row.kind === 'favourite'), profile: profiles[0]?.data ?? null,
      latestWeight: weights[0]?.data.value ?? null });
  });
}

export function POST(request) {
  return handle(request, async access => {
    const { sql, owner } = access;
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') return fail('Invalid request.');
    const { kind, id, date } = body;
    if (id && !isId(id)) return fail('Invalid record ID.');
    if (kind === 'profile') {
      let data;
      try { data = profileData(body); } catch (error) { return fail(error.message); }
      await sql`INSERT INTO mayavi_health_profiles(owner,data) VALUES(${owner},${JSON.stringify(data)}::jsonb)
        ON CONFLICT (owner) DO UPDATE SET data=excluded.data,updated_at=now()`;
      return ok({ saved: true });
    }
    if (kind === 'estimate') {
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (text.length > 1200 || (!text && !body.image)) return fail('Enter meal text or choose a photo.');
      const { image, meal } = body;
      let photoHash;
      const findPhoto = async () => (await sql.query(`SELECT ${rowFields} FROM mayavi_health_records
        WHERE owner=$1 AND photo_hash=$2`, [owner, photoHash]))[0];
      const photoResult = async (entry, duplicate) => {
        const records = await readDays(sql, owner, entry.date, entry.date);
        const [day] = reportRows(records, entry.date, entry.date);
        return ok({ entry, duplicate, dailyCalories: day.calories, suggestions: entry.data.items });
      };
      if (image) {
        if (!dateValid(date) || !meals.includes(meal)) return fail('Choose a valid date and meal.');
        if (typeof image !== 'string' || image.length > 3900000 ||
            !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(image))
          return fail('Choose a JPEG, PNG or WebP photo under 2.8 MB.');
        photoHash = createHash('sha256').update(Buffer.from(image.split(',')[1], 'base64')).digest('hex');
        const existing = await findPhoto();
        if (existing) return photoResult(existing, true);
      }
      let suggestions;
      if (image || body.useAI) {
        try {
          const oidcToken = process.env.VERCEL === '1' ? request.headers.get('x-vercel-oidc-token') : '';
          const items = await recognizeMeal(text, image, oidcToken);
          suggestions = items.flatMap(item => {
            try {
              return [estimatedFood({ name: item.name, quantity: item.grams, estimatedValues: item.values })];
            } catch {
              return [];
            }
          });
        } catch (error) { return fail(error.message, 503); }
      } else {
        suggestions = parseMeal(text, foodsFrom(await saved(access)));
      }
      if (!suggestions.length) return fail('No foods were identified. Try the manual food search.');
      if (!image) return ok({ suggestions });
      const data = JSON.stringify({ meal, items: suggestions });
      const [entry] = await sql`INSERT INTO mayavi_health_records(id,owner,kind,entry_date,data,photo,photo_hash)
        VALUES(${randomUUID()}::uuid,${owner},'meal',${date}::date,${data}::jsonb,${image},${photoHash})
        ON CONFLICT (owner, photo_hash) WHERE photo_hash IS NOT NULL DO NOTHING
        RETURNING id, kind, entry_date::text AS date, created_at AS "createdAt", true AS "hasPhoto", data`;
      if (entry) return photoResult(entry, false);
      const existing = await findPhoto();
      return existing ? photoResult(existing, true) : fail('The photo entry changed. Upload it again.', 409);
    }
    if (kind === 'favourite' || kind === 'repeat') {
      if (!isId(body.sourceId)) return fail('Select a previous meal.');
      if (kind === 'repeat' && (!dateValid(date) || !meals.includes(body.meal))) return fail('Select a valid date and meal.');
      const [source] = await sql`SELECT data FROM mayavi_health_records WHERE owner=${owner}
        AND id=${body.sourceId}::uuid AND kind IN ('meal','favourite')`;
      if (!source) return fail('Meal not found.', 404);
      const data = { ...source.data, meal: kind === 'repeat' ? body.meal : source.data.meal };
      await sql`INSERT INTO mayavi_health_records(id,owner,kind,entry_date,data)
        VALUES(${randomUUID()}::uuid,${owner},${kind === 'repeat' ? 'meal' : 'favourite'},
        ${kind === 'repeat' ? date : null}::date,${JSON.stringify(data)}::jsonb)`;
      return ok({ saved: true });
    }
    if (kind !== 'food' && !dateValid(date)) return fail('Choose a valid date.');
    const existing = id && (await sql`SELECT data FROM mayavi_health_records WHERE owner=${owner} AND id=${id}::uuid AND kind=${kind}`)[0];
    if (id && !existing) return fail('Record not found.', 404);
    const foods = ['meal', 'food'].includes(kind) ? foodsFrom(await saved(access)).filter(food => food.id !== id) : [];
    let data;
    try { data = recordData(kind, body, foods, existing); } catch (error) { return fail(error.message); }
    if (kind === 'food' && body.usdaId) {
      const match = /^USDA FoodData Central · (\d+)$/.exec(body.usdaId);
      if (!match) return fail('Invalid USDA food reference.');
      data.source = body.usdaId + ' (imported values)';
    }
    const json = JSON.stringify(data);
    const entryDate = kind === 'food' ? null : date;
    if (id) {
      const rows = await sql`UPDATE mayavi_health_records SET entry_date=${entryDate}::date,data=${json}::jsonb
        WHERE owner=${owner} AND id=${id}::uuid AND kind=${kind} RETURNING id`;
      if (!rows.length) return fail('Record not found.', 404);
    } else if (kind === 'weight') {
      await sql`INSERT INTO mayavi_health_records(id,owner,kind,entry_date,data)
        VALUES(${randomUUID()}::uuid,${owner},'weight',${entryDate}::date,${json}::jsonb)
        ON CONFLICT (owner,entry_date) WHERE kind='weight' DO UPDATE SET data=excluded.data`;
    } else {
      await sql`INSERT INTO mayavi_health_records(id,owner,kind,entry_date,data)
        VALUES(${randomUUID()}::uuid,${owner},${kind},${entryDate}::date,${json}::jsonb)`;
    }
    return ok({ saved: true });
  });
}

export function DELETE(request) {
  return handle(request, async ({ sql, owner }, params) => {
    const id = params.get('id');
    if (!isId(id)) return fail('Invalid record ID.');
    const rows = await sql`DELETE FROM mayavi_health_records WHERE owner=${owner} AND id=${id}::uuid RETURNING id`;
    return rows.length ? ok({ saved: true }) : fail('Record not found.', 404);
  });
}
