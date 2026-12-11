import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalog, parseMeal, searchFoods } from '../lib/health/catalog.mjs';
import { estimates, reportDates, reportRows } from '../lib/health/model.mjs';
import { recordData, profileData } from '../lib/health/validation.mjs';
import { exportReport } from '../lib/health/reports.js';
import { GET, POST, DELETE } from '../app/api/health/route.js';

test('Hindi and English searches resolve foods and text quantities are editable', () => {
  assert.equal(searchFoods('रोटी', catalog)[0].id, 'roti');
  assert.equal(searchFoods('chapati', catalog)[0].id, 'roti');
  const items = parseMeal('2 roti, 1 katori dal, 1 cup chai', catalog);
  assert.deepEqual(items.map(i => [i.foodId, i.quantity, i.unit]), [
    ['roti', 2, 'pieces'], ['dal', 1, 'katori'], ['chai', 1, 'cup'],
  ]);
  const result = recordData('meal', { meal: 'Breakfast', items }, catalog);
  const expected = catalog.find(f => f.id === 'roti').values.calories * .6
    + catalog.find(f => f.id === 'dal').values.calories * 1.5
    + catalog.find(f => f.id === 'chai').values.calories * 2.4;
  assert.ok(Math.abs(result.items.reduce((total, item) => total + item.values.calories, 0) - expected) < .001);
});

test('recipe includes oil, ghee and sugar with yield conversion', () => {
  const ingredients = ['oil', 'ghee', 'sugar'].map(foodId => ({ foodId, quantity: 10, unit: 'g' }));
  const food = recordData('food', { name: 'Recipe', ingredients, yieldGrams: 50 }, catalog);
  assert.ok(Math.abs(food.values.calories - 434.2) < .001);
  assert.equal(food.values.sugar, 19.96);
  assert.equal(food.values.fat, 40);
});

test('date ranges cross months correctly and report rows aggregate only requested days', () => {
  assert.deepEqual(reportDates('2028-03-03', 'weekly'), ['2028-02-26', '2028-03-03']);
  assert.deepEqual(reportDates('2028-02-29', 'monthly'), ['2028-02-01', '2028-02-29']);
  assert.throws(() => reportDates('2027-02-29', 'daily'));
  const records = [{ date: '2028-02-29', kind: 'weight', data: { value: 70 } },
    { date: '2028-02-28', kind: 'water', data: { value: 250 } }];
  assert.deepEqual(reportRows(records, '2028-02-29', '2028-03-01').map(r => [r.date, r.weight, r.water]),
    [['2028-02-29', 70, 0], ['2028-03-01', null, 0]]);
});

test('BMI, BMR and TDEE use profile estimates without assigning calorie targets', () => {
  const p = profileData({ age: 40, height: 170, currentWeight: 70, targetWeight: 65, activity: 'light',
    formula: 'female', targets: {}, clinicianApproved: true });
  const result = estimates(p);
  assert.ok(Math.abs(result.bmi - 24.22145) < .001);
  assert.equal(result.bmr, 1401.5);
  assert.equal(result.tdee, 1927.0625);
  assert.equal(p.targets.calories, null);
});

test('PDF and Excel exports are readable and include the filtered dates', async () => {
  const rows = reportRows([], '2028-02-01', '2028-02-29');
  const [pdf] = await exportReport('pdf', rows);
  const { PDFDocument } = await import('pdf-lib');
  assert.equal((await PDFDocument.load(pdf)).getPageCount(), 2);
  const meal = { id: 'rice-photo', hasPhoto: true, kind: 'meal', date: '2028-02-29', createdAt: '2028-02-29T08:30:00Z',
    data: { meal: 'Lunch', items: [{ name: 'Rice', quantity: 100, unit: 'g', values: { calories: 130 } }] } };
  const { default: sharp } = await import('sharp');
  const photo = await sharp({ create: { width: 30, height: 20, channels: 3, background: '#abcd12' } }).webp().toBuffer();
  const [xlsx] = await exportReport('xlsx', rows, [meal, { kind: 'water' }], async id => {
    assert.equal(id, meal.id);
    return 'data:image/webp;base64,' + photo.toString('base64');
  });
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(xlsx);
  assert.equal(book.getWorksheet('Daily totals').getCell('A30').value, '2028-02-29');
  const foodLog = book.getWorksheet('Food log');
  assert.deepEqual(foodLog.getRow(2).values.slice(1), ['2028-02-29', '2:00 pm', 'Lunch', 'Rice', 100, 'g', 130]);
  assert.equal(foodLog.rowCount, 2);
  const [image] = foodLog.getImages();
  assert.equal(image.range.tl.nativeCol, 7);
  assert.equal(image.range.tl.nativeRow, 1);
  assert.equal((await sharp(book.getImage(image.imageId).buffer).metadata()).format, 'jpeg');
});

test('read, mutation, report and estimate endpoints deny signed-out access', async () => {
  const route = 'https://mayavi.local/api/health';
  for (const [fn, method, query] of [[GET, 'GET', ''], [GET, 'GET', '?format=pdf'], [GET, 'GET', '?usda=rice'],
    [POST, 'POST', ''], [DELETE, 'DELETE', '']]) {
    const response = await fn(new Request(route + query, { method }));
    assert.equal(response.status, 403);
    assert.match(response.headers.get('cache-control'), /no-store/);
  }
});

test('AI meal nutrition is editable and saved as a portion snapshot in daily history', () => {
  const input = { name: 'Paneer bowl', quantity: 150, estimatedValues: {
    calories: 210, protein: 12, carbs: 10, fat: 14,
  }};
  const data = recordData('meal', { meal: 'Lunch', items: [input] }, catalog);
  const [report] = reportRows([{ kind: 'meal', date: '2026-12-11', data }], '2026-12-11', '2026-12-11');
  assert.deepEqual([report.calories, report.protein, report.carbs, report.fat], [315, 18, 15, 21]);
  const edited = recordData('meal', { meal: 'Lunch', items: [{ ...data.items[0], quantity: 100 }] }, catalog);
  assert.equal(edited.items[0].values.protein, 12);
  assert.throws(() => recordData('meal', { meal: 'Lunch', items: [
    { ...input, estimatedValues: { ...input.estimatedValues, fat: -1 } },
  ] }, catalog));
});
