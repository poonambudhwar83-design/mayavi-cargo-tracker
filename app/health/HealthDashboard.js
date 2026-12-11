'use client';

import { useEffect, useId, useState } from 'react';
import { activity, estimates, meals, metrics, nutrients, portion, today, units } from '../../lib/health/model.mjs';
import { searchFoods, sources } from '../../lib/health/catalog.mjs';
import { estimatedFood, estimatedMacros } from '../../lib/health/validation.mjs';
import styles from './health.module.css';

const api = '/api/health';
const excelLogUrl = date => api + '?' + new URLSearchParams({ date, format: 'xlsx' });
const blank = () => ({ foodId: '', quantity: 100, unit: 'g' });
const number = (v, digits = 1) => v == null ? '—' : Number(v.toFixed(digits)).toLocaleString('en-IN');
const mealCalories = rows => rows.reduce((total, row) =>
  row.data.items.reduce((subtotal, item) => subtotal + (item.values.calories ?? 0), total), 0);
const mealTime = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit',
});
const nutritionFields = Object.entries(nutrients);
const tabs = ['Diary', 'Activity', 'Progress', 'Foods', 'Profile'];
const profileDefault = { activity: 'sedentary', formula: 'unspecified', targets: {} };
const foodDefault = { name: '', hindi: '', values: {}, portions: {} };

async function request(url, options) {
  const response = await fetch(url, { ...options, cache: 'no-store' });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error || 'Mayavi Health is temporarily unavailable.'), { status: response.status });
  return result;
}
async function readMealPhoto(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    throw new Error('Choose a JPEG, PNG or WebP photo.');
  let photo = file;
  if (file.size > 2800000) {
    const bitmap = await createImageBitmap(file).catch(() => {
      throw new Error('This photo could not be opened. Try another JPEG, PNG or WebP.');
    });
    try {
      const ratio = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
      canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      photo = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .82));
    } finally {
      bitmap.close();
    }
    if (!photo || photo.size > 2800000) throw new Error('Choose a smaller photo.');
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('The photo could not be read.'));
    reader.readAsDataURL(photo);
  });
}

function PhotoCalories({ date, setDate, onSaved, inDiary = false }) {
  const inputId = useId();
  const [meal, setMeal] = useState('Breakfast');
  const [result, setResult] = useState(null);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');

  async function upload(event) {
    const file = event.currentTarget.files[0];
    event.currentTarget.value = '';
    if (!file || waiting) return;
    setWaiting(true);
    setResult(null);
    setError('');
    try {
      const image = await readMealPhoto(file);
      const saved = await request(api, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'estimate', image, date, meal }),
      });
      setResult(saved);
      onSaved(saved.entry.date);
    } catch (error) {
      setError(error.status === 403 ? 'Sign in to Mayavi as admin and try again.' : error.message);
    } finally {
      setWaiting(false);
    }
  }

  return <section className={styles.card}>
    {inDiary ? <h2>Log a food photo</h2> : <h1>Photo Calorie Counter</h1>}
    <div className={styles.formGrid}>
      {setDate && <Field name="Meal date" type="date" value={date} disabled={waiting}
        onChange={value => { if (value) { setDate(value); setResult(null); } }}/>}
      <label className={styles.field}>Photo meal category
        <select value={meal} onChange={e => setMeal(e.target.value)} disabled={waiting}>
          {meals.map(name => <option key={name}>{name}</option>)}
        </select>
      </label>
    </div>
    <label className={styles.field} htmlFor={inputId}>Upload food photo</label>
    <input id={inputId} type="file" accept="image/jpeg,image/png,image/webp" onChange={upload} disabled={waiting}/>
    <small>AI estimates the calories and automatically logs the meal for {date}.</small>
    <div role="status">
      {waiting && <p>Analyzing and logging meal…</p>}
      {result && <>
        <p className={styles.calorieResult}>About <strong>{number(mealCalories([result.entry]), 0)} kcal</strong></p>
        <p>{result.duplicate ? 'Photo already logged' : 'Added to diary'} · {result.entry.date} · {mealTime.format(new Date(result.entry.createdAt))} IST · {result.entry.data.meal}</p>
        {inDiary && <table className={styles.photoTable} aria-label="Foods identified in photo">
          <thead><tr><th scope="col">Food item</th><th scope="col">Est. quantity</th><th scope="col">Calories</th></tr></thead>
          <tbody>{result.entry.data.items.map((item, index) => <tr key={index}>
            <td>{item.name}</td><td>{number(item.quantity, 2)} {item.unit}</td><td>{number(item.values.calories)} kcal</td>
          </tr>)}</tbody>
        </table>}
      </>}
    </div>
    {error && <p className={styles.alert} role="alert">{error}</p>}
  </section>;
}

function SavedFoodLog({ data, date, error }) {
  const rows = data?.records.filter(row => row.kind === 'meal') ?? [];
  return <section className={styles.card} aria-labelledby="saved-food-title">
    <div className={styles.heading}>
      <h2 id="saved-food-title">Saved food log · {date}</h2>
      {rows.length > 0 && <a href={excelLogUrl(date)}>Download Excel</a>}
    </div>
    {error && <p className={styles.alert} role="alert">{error}</p>}
    {!data && !error && <p role="status">Loading saved meals…</p>}
    {data && !rows.length && <p className={styles.muted}>No meals logged on this date.</p>}
    {rows.length > 0 && <div className={styles.foodSheetScroll} tabIndex={0} role="region" aria-label="Scrollable food log">
      <table className={styles.foodSheet} aria-labelledby="saved-food-title">
        <thead><tr>{['Date', 'Time (IST)', 'Meal', 'Food item', 'Est. quantity', 'Calories (kcal)', 'Photo']
          .map(header => <th key={header} scope="col">{header}</th>)}</tr></thead>
        <tbody>{rows.flatMap(row => row.data.items.map((item, index) => <tr key={row.id + '-' + index}>
          <td>{row.date}</td>
          <td>{row.createdAt ? <time dateTime={row.createdAt}>{mealTime.format(new Date(row.createdAt))}</time> : '—'}</td>
          <td>{row.data.meal}</td>
          <td>{item.name}</td>
          <td className={styles.numeric}>{number(item.quantity, 2)} {item.unit}</td>
          <td className={styles.numeric}>{number(item.values.calories, 2)}</td>
          {index === 0 && <td rowSpan={row.data.items.length}>{row.hasPhoto
            ? <a href={api + '?photo=' + row.id} target="_blank" rel="noreferrer" aria-label={'View photo for ' + row.data.meal}>View</a>
            : '—'}</td>}
        </tr>))}</tbody>
        <tfoot><tr><th scope="row" colSpan={5}>Daily calorie total</th>
          <td className={styles.numeric}>{number(data.report.at(-1).calories, 2)}</td><td/></tr></tfoot>
      </table>
    </div>}
  </section>;
}

function Field({ name, value, onChange, type = 'number', ...props }) {
  return <label className={styles.field}>{name}<input type={type} value={value ?? ''} onChange={event => onChange(event.target.value)}
    {...(type === 'number' ? { min: 0, step: 'any' } : {})} {...props}/></label>;
}
function FoodRows({ items, setItems, foods }) {
  const change = (index, changes) => setItems(items.map((item, i) => i === index ? { ...item, ...changes } : item));
  return <>
    {items.map((item, i) => {
      const Row = item.estimatedValues ? EstimatedFoodRow : FoodRow;
      return <Row key={i} item={item} foods={foods} change={changes => change(i, changes)}
        remove={() => setItems(items.filter((_, j) => j !== i))}/>;
    })}
    <button type="button" disabled={items.length >= 30} onClick={() => setItems([...items, blank()])}>+ Add food</button>
  </>;
}
function EstimatedFoodRow({ item, change, remove }) {
  let values;
  try { values = estimatedFood(item).values; } catch {}
  return <fieldset className={styles.estimateRow}>
    <legend>AI estimate per 100 g</legend>
    <div className={styles.heading}>
      <Field name="Food name" type="text" required maxLength={100} value={item.name} onChange={name => change({ name })}/>
      <button type="button" aria-label="Remove food" onClick={remove}>×</button>
    </div>
    <div className={styles.estimateFields}>
      <Field name="Portion (g)" required min=".01" value={item.quantity} onChange={quantity => change({ quantity })}/>
      {estimatedMacros.map(key => <Field key={key} name={nutrients[key].join(' · ')} required
        max={key === 'calories' ? 900 : 100} value={item.estimatedValues[key]}
        onChange={value => change({ estimatedValues: { ...item.estimatedValues, [key]: value } })}/>)}
    </div>
    {values && <small>Portion estimate · {number(values.calories)} kcal · {number(values.protein)} g protein · {number(values.carbs)} g carbs · {number(values.fat)} g fat</small>}
  </fieldset>;
}
function FoodRow({ item, foods, change, remove }) {
  const food = foods.find(food => food.id === item.foodId);
  const [query, setQuery] = useState('');
  const matches = searchFoods(query, foods).filter(option => option.id !== food?.id);
  let kcal;
  try { if (food) kcal = portion(food, item.quantity, item.unit).calories; } catch {}
  return <div className={styles.foodRow}>
    <div className={styles.field}>
      <Field name="Search in Hindi or English" type="search" value={query} placeholder="e.g. roti, रोटी" onChange={setQuery}/>
      <select aria-label="Food" value={item.foodId} onChange={event => {
        const next = foods.find(candidate => candidate.id === event.target.value);
        change({ foodId: event.target.value, unit: next?.portions?.[item.unit] ? item.unit : 'g' });
        setQuery('');
      }}>
        <option value="">{item.name ? 'Match ' + item.name : 'Select food'}</option>
        {item.foodId && !food && <option value={item.foodId}>{item.name} (saved)</option>}
        {food && <option value={food.id}>{food.name} · {food.hindi}</option>}
        {matches.map(option => <option key={option.id} value={option.id}>{option.name}{option.hindi && ' · ' + option.hindi}</option>)}
      </select>
    </div>
    <Field name="Quantity" required min=".01" value={item.quantity} onChange={quantity => change({ quantity })}/>
    <label className={styles.field}>Unit<select value={item.unit} onChange={event => change({ unit: event.target.value })}>
      {units.filter(unit => unit === item.unit || unit === 'g' || food?.portions?.[unit]).map(unit => <option key={unit} value={unit}>{unit === 'g' ? 'grams' : unit}</option>)}
    </select></label>
    <small>{kcal == null ? '—' : number(kcal) + ' kcal est.'}</small>
    <button type="button" aria-label="Remove food" onClick={remove}>×</button>
  </div>;
}
function Chart({ rows, field, title, unit }) {
  const values = rows.map((row, i) => ({ i, value: row[field] })).filter(point => point.value != null);
  const min = field === 'weight' && values.length ? Math.min(...values.map(x => x.value)) - 1 : 0;
  const max = values.length ? Math.max(min + 1, ...values.map(x => x.value)) : 1;
  const coordinates = values.map(({ i, value }) => [24 + 452 * (rows.length === 1 ? .5 : i / (rows.length - 1)), 112 - 85 * (value - min) / (max - min)]);
  return <div className={styles.chart}><h3>{title}</h3>
    {values.length ? <svg viewBox="0 0 500 142" role="img" aria-label={title + ' in ' + unit}>
      {[27, 69, 112].map(y => <line key={y} x1="24" x2="476" y1={y} y2={y} stroke="currentColor" opacity=".17"/>)}
      <polyline points={coordinates.map(point => point.join(',')).join(' ')} fill="none" stroke="var(--accent)" strokeWidth="3"/>
      {coordinates.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="4" fill="var(--accent)"><title>{rows[values[i].i].date} · {number(values[i].value)} {unit}</title></circle>)}
      <text x="24" y="135" fontSize="11" fill="currentColor">{rows[0]?.date}</text>
      {rows.length > 1 && <text x="476" y="135" textAnchor="end" fontSize="11" fill="currentColor">{rows.at(-1)?.date}</text>}
    </svg> : <p>No entries for this period.</p>}
  </div>;
}
function Progress({ data, date, period, setPeriod }) {
  const [field, setField] = useState('calories');
  const [title, unit] = nutrients[field];
  const download = format => api + '?' + new URLSearchParams({ date, period, format });
  return <section className={styles.card}>
    <div className={styles.heading}><h2>Progress reports</h2>
      <div className={styles.actions}>
        <select aria-label="Report period" value={period} onChange={event => setPeriod(event.target.value)}>
          <option value="daily">Daily</option><option value="weekly">7 days ending on selected date</option><option value="monthly">Month to selected date</option>
        </select>
        <a href={download('pdf')}>Download PDF</a><a href={download('xlsx')}>Download Excel</a>
      </div>
    </div>
    <label className={styles.field}>Nutrient shown<select value={field} onChange={event => setField(event.target.value)}>
      {nutritionFields.map(([key, [name]]) => <option key={key} value={key}>{name}</option>)}
    </select></label>
    <div className={styles.columns}><Chart rows={data.report} field={field} title={title + ' (' + unit + ')'} unit={unit}/>
      <Chart rows={data.report} field="weight" title="Weight (kg)" unit="kg"/></div>
    <div className={styles.table}><table><thead><tr><th>Date</th>{nutritionFields.map(([key, [name, unit]]) =>
      <th key={key}>{name} ({unit})</th>)}<th>Weight (kg)</th></tr></thead>
      <tbody>{data.report.map(row => <tr key={row.date}><th scope="row">{row.date}{row.incomplete ? ' *' : ''}</th>
        {nutritionFields.map(([key]) => <td key={key}>{number(row[key])}</td>)}<td>{number(row.weight)}</td></tr>)}</tbody></table></div>
    <p className={styles.muted}>* Some foods have missing nutrient values. Totals include available values.</p>
  </section>;
}
function Profile({ initial, onSave, saving }) {
  const [profile, setProfile] = useState(initial || profileDefault);
  const update = (key, value) => setProfile(current => ({ ...current, [key]: value }));
  return <form className={styles.card} onSubmit={e => { e.preventDefault(); onSave({ ...profile, kind: 'profile' }); }}>
    <h2>Personal profile</h2>
    <div className={styles.formGrid}>
      {[['age', 'Age (years)'], ['height', 'Height (cm)'], ['currentWeight', 'Current weight (kg)'], ['targetWeight', 'Target weight (kg)']].map(([key, name]) =>
        <Field key={key} name={name} value={profile[key]} onChange={value => update(key, value)} required/>)}
      <label className={styles.field}>Activity level<select value={profile.activity} onChange={e => update('activity', e.target.value)}>
        {Object.keys(activity).map(value => <option key={value}>{value}</option>)}
      </select></label>
      <label className={styles.field}>BMR formula<select value={profile.formula} onChange={e => update('formula', e.target.value)}>
        <option value="unspecified">Skip BMR and TDEE</option><option value="female">Mifflin–St Jeor, female</option><option value="male">Mifflin–St Jeor, male</option>
      </select></label>
    </div>
    <h3>Daily nutrition targets</h3>
    <div className={styles.formGrid}>
      {nutritionFields.map(([key, [name, unit]]) => <Field key={key} name={name + ' (' + unit + ')'} value={profile.targets[key]}
        onChange={value => update('targets', { ...profile.targets, [key]: value })}/>)}
      <Field name="Water (ml)" value={profile.waterTarget} onChange={value => update('waterTarget', value)}/>
    </div>
    <label className={styles.check}><input type="checkbox" checked={profile.clinicianApproved || false} onChange={e => update('clinicianApproved', e.target.checked)}/> My clinician approved these targets</label>
    <button className={styles.primary} disabled={saving}>Save profile</button>
  </form>;
}
function Foods({ foods, onSave, remove, saving, setError }) {
  const [food, setFood] = useState(foodDefault);
  const [mode, setMode] = useState('custom');
  const [ingredients, setIngredients] = useState([blank()]);
  const [query, setQuery] = useState('');
  const [libraryQuery, setLibraryQuery] = useState('');
  const [found, setFound] = useState([]);
  const [looking, setLooking] = useState(false);
  const change = (key, value) => setFood(current => ({ ...current, [key]: value }));
  async function search(event) {
    event.preventDefault();
    setLooking(true);
    setError('');
    try { setFound((await request(api + '?usda=' + encodeURIComponent(query))).results); }
    catch (error) { setError(error.message); }
    finally { setLooking(false); }
  }
  return <div className={styles.stack}>
    <section className={styles.card}>
      <h2>Food catalogue</h2>
      <Field name="Search in Hindi or English" type="search" value={libraryQuery} onChange={setLibraryQuery} placeholder="e.g. dal, दाल"/>
      <div className={styles.library}>{searchFoods(libraryQuery, foods).map(option =>
        <article key={option.id}><strong>{option.name}{option.hindi && ' · ' + option.hindi}</strong>
          <small>{number(option.values.calories)} kcal per 100 g · {option.source}</small>
          {option.id.includes('-') && <div className={styles.actions}>
            <button type="button" onClick={() => { setFood(option); setMode(option.ingredients ? 'recipe' : 'custom'); setIngredients(option.ingredients || [blank()]); }}>Edit</button>
            <button type="button" onClick={() => { if (confirm('Delete this saved food?')) remove(option.id); }}>Delete</button>
          </div>}
        </article>)}</div>
    </section>
    <form className={styles.card} onSubmit={async e => {
      e.preventDefault();
      if (await onSave({ ...food, kind: 'food', ingredients: mode === 'recipe' ? ingredients : null })) {
        setFood(foodDefault); setIngredients([blank()]);
      }
    }}>
      <div className={styles.heading}><h2>{food.id ? 'Edit saved food' : 'Create food'}</h2>
        <select aria-label="Food type" value={mode} onChange={e => setMode(e.target.value)}>
          <option value="custom">Custom food</option><option value="recipe">Homemade recipe</option>
        </select></div>
      <div className={styles.formGrid}>
        <Field name="English name" type="text" required maxLength={100} value={food.name} onChange={value => change('name', value)}/>
        <Field name="Hindi name" type="text" maxLength={100} value={food.hindi} onChange={value => change('hindi', value)}/>
      </div>
      {mode === 'recipe' ? <>
        <Field name="Total cooked recipe weight (g)" value={food.yieldGrams} required min="1" onChange={value => change('yieldGrams', value)}/>
        <p>Add every ingredient, including oil, ghee and sugar used in the recipe.</p>
        <FoodRows items={ingredients} setItems={setIngredients} foods={foods.filter(option => option.id !== food.id)}/>
      </> : <>
        <h3>Nutrients per 100 g</h3>
        <div className={styles.formGrid}>{nutritionFields.map(([key, [name, unit]]) =>
          <Field key={key} name={name + ' (' + unit + ')'} required={key === 'calories'} value={food.values[key]}
            onChange={value => change('values', { ...food.values, [key]: value })}/>)}</div>
      </>}
      <h3>Grams per household serving</h3>
      <div className={styles.formGrid}>{units.filter(unit => unit !== 'g').map(unit =>
        <Field key={unit} name={unit === 'ml' ? 'Grams in 1 ml' : 'Grams in 1 ' + (unit === 'pieces' ? 'piece' : unit)} value={food.portions[unit]}
          onChange={value => change('portions', { ...food.portions, [unit]: value })}/>)}</div>
      <div className={styles.actions}>
        <button className={styles.primary} disabled={saving}>Save food</button>
        {(food.id || food.usdaId) && <button type="button" onClick={() => { setFood(foodDefault); setIngredients([blank()]); }}>Clear form</button>}
      </div>
    </form>
    <section className={styles.card}>
      <h2>USDA FoodData Central</h2>
      <form className={styles.actions} onSubmit={search}>
        <Field type="search" name="Search USDA foods" value={query} onChange={setQuery} maxLength={100} required/>
        <button disabled={looking}>{looking ? 'Searching…' : 'Search'}</button>
      </form>
      <div className={styles.library}>{found.map(result => <article key={result.source}><a href={result.url} target="_blank" rel="noreferrer">{result.name}</a>
        <small>{number(result.values.calories)} kcal per 100 g</small>
        <button type="button" onClick={() => { setMode('custom'); setFood({ ...foodDefault, ...result, usdaId: result.source }); }}>Load into food form</button>
      </article>)}</div>
    </section>
    <section className={styles.card}><h2>Nutrition references</h2>
      <p>Starter foods and household portions are estimates. Homemade recipes vary by ingredients and cooking yield.</p>
      <p>Indian Food Composition Tables and Indian Nutrient Databank are reference publications. Their data require verified terms before import.</p>
      <ul>{sources.map(([name, url]) => <li key={name}><a href={url} target="_blank" rel="noreferrer">{name}</a></li>)}</ul>
    </section>
  </div>;
}
function Diary({ data, date, onSave, onPhotoSaved, remove, setError, saving }) {
  const [meal, setMeal] = useState('Breakfast');
  const [items, setItems] = useState([blank()]);
  const [editing, setEditing] = useState(undefined);
  const [text, setText] = useState('');
  const [useAI, setAI] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [historyDate, setHistoryDate] = useState('');
  const [history, setHistory] = useState([]);
  const [suggested, setSuggested] = useState(false);
  const rows = data.records.filter(row => row.kind === 'meal');
  function reset() {
    setEditing(undefined);
    setItems([blank()]);
    setSuggested(false);
  }
  async function estimate(event) {
    event.preventDefault();
    setWaiting(true);
    setError('');
    try {
      const result = await request(api, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'estimate', text, useAI }) });
      setEditing(undefined);
      setItems(result.suggestions);
      setSuggested(true);
    } catch (error) { setError(error.message); }
    finally { setWaiting(false); }
  }
  async function loadHistory(event) {
    event.preventDefault();
    setError('');
    try {
      const previous = await request(api + '?date=' + encodeURIComponent(historyDate));
      setHistory(previous.records.filter(row => row.kind === 'meal'));
      if (!previous.records.some(row => row.kind === 'meal')) setError('No meals on that date.');
    } catch (error) { setError(error.message); }
  }
  const repeat = row => onSave({ kind: 'repeat', sourceId: row.id, meal, date });
  return <div className={styles.stack}>
    <div className={styles.columns}>
      <section className={styles.card}>
        <div className={styles.heading}><h2>Food diary</h2>
          {rows.length > 0 && <a href={excelLogUrl(date)}>Download Excel with photos</a>}
        </div>
        {!rows.length && <p className={styles.muted}>No meals logged on this date.</p>}
        {meals.map(name => {
          const entries = rows.filter(row => row.data.meal === name);
          if (!entries.length) return null;
          return <div className={styles.meal} key={name}>
          <h3>{name} <small>· {number(mealCalories(entries))} kcal</small></h3>
          {entries.map(row => <article key={row.id} className={styles.entry}>
            {row.hasPhoto && <a href={api + '?photo=' + row.id} target="_blank" rel="noreferrer" aria-label="Open meal photo">
              {/* The protected photo endpoint uses the current Mayavi session. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className={styles.thumbnail} src={api + '?photo=' + row.id} alt="Meal photo" loading="lazy"/>
            </a>}
            <div className={styles.entryItems}>
              {row.createdAt && <time dateTime={row.createdAt}>{mealTime.format(new Date(row.createdAt))} IST</time>}
              {row.data.items.map((item, i) => <div key={i}>{item.name} <small>{number(item.quantity, 2)} {item.unit} · {number(item.values.calories)} kcal</small></div>)}
            </div>
            <div className={styles.actions}>
              <button type="button" onClick={() => { setEditing(row.id); setMeal(name); setItems(row.data.items); setSuggested(false); }}>Edit</button>
              <button type="button" disabled={saving} onClick={() => onSave({ kind: 'favourite', sourceId: row.id })}>Favourite</button>
              <button type="button" disabled={saving} onClick={() => { if (confirm('Delete this meal?')) remove(row.id); }}>Delete</button>
            </div>
          </article>)}
        </div>;
        })}
      </section>
      <div className={styles.stack}>
        <PhotoCalories key={date} date={date} onSaved={onPhotoSaved} inDiary/>
        <section className={styles.card}>
          <h2>Describe a meal</h2>
          <form onSubmit={estimate} className={styles.stack}>
            <Field name="Meal description" type="text" value={text} onChange={setText} placeholder="2 roti, 1 katori dal, 1 cup chai" maxLength={1200}/>
            <label className={styles.check}><input type="checkbox" checked={useAI} onChange={e => setAI(e.target.checked)}/> Use AI to interpret text</label>
            <div className={styles.actions}><button disabled={waiting || !text.trim()}>Estimate from text</button></div>
          </form>
        </section>
        <form className={styles.card} onSubmit={async e => {
          e.preventDefault();
          if (await onSave({ kind: 'meal', id: editing, meal, items, date })) reset();
        }}>
          <div className={styles.heading}><h2>{editing ? 'Edit meal' : 'Log a meal'}</h2>
            <select aria-label="Meal category" value={meal} onChange={e => setMeal(e.target.value)}>{meals.map(name => <option key={name}>{name}</option>)}</select>
          </div>
          {suggested && <p>Review the foods, portions and nutrition estimates before saving.</p>}
          <FoodRows items={items} setItems={setItems} foods={data.foods}/>
          <div className={styles.actions}><button className={styles.primary} disabled={saving || !items.length}>Save meal</button>
            {editing && <button type="button" onClick={reset}>Cancel edit</button>}</div>
        </form>
      </div>
    </div>
    <section className={styles.card}><h2>Repeat a meal</h2>
      <p>Repeat a favourite or choose a diary date. Meals are copied to {meal.toLowerCase()} on {date}.</p>
      <form className={styles.actions} onSubmit={loadHistory}>
        <Field name="Previous date" type="date" required value={historyDate} onChange={value => { setHistoryDate(value); setHistory([]); }}/>
        <button>Find meals</button>
      </form>
      <div className={styles.library}>{[...data.favourites, ...history].map(row => <article key={row.id}>
        <strong>{row.data.meal} · {row.date || 'Favourite'}</strong><small>{row.data.items.map(item => item.name).join(', ')}</small>
        <div className={styles.actions}><button disabled={saving} onClick={() => repeat(row)}>Repeat</button>
          {row.kind === 'favourite' && <button disabled={saving} onClick={() => { if (confirm('Remove this favourite?')) remove(row.id); }}>Remove</button>}</div>
      </article>)}</div>
    </section>
  </div>;
}
function Activity({ data, date, onSave, remove, saving }) {
  const [kind, setKind] = useState('water');
  const [value, setValue] = useState('');
  const [id, setId] = useState(undefined);
  const [name, unit] = metrics[kind];
  return <section className={styles.card}>
    <h2>Activity and weight log</h2>
    <form className={styles.actions} onSubmit={async e => {
      e.preventDefault();
      if (await onSave({ kind, value, id, date })) { setValue(''); setId(undefined); }
    }}>
      <label className={styles.field}>Metric<select value={kind} onChange={e => { setKind(e.target.value); setId(undefined); setValue(''); }}>
        {Object.entries(metrics).map(([key, [name]]) => <option key={key} value={key}>{name}</option>)}
      </select></label>
      <Field name={name + ' (' + unit + ')'} required value={value} onChange={setValue}/>
      <button className={styles.primary} disabled={saving}>{id ? 'Save changes' : 'Log ' + name.toLowerCase()}</button>
      {id && <button type="button" onClick={() => { setId(undefined); setValue(''); }}>Cancel</button>}
    </form>
    <div className={styles.library}>
      {data.records.filter(row => Object.hasOwn(metrics, row.kind)).map(row => <article key={row.id}>
        <strong>{metrics[row.kind][0]}</strong><small>{number(row.data.value)} {metrics[row.kind][1]}</small>
        <div className={styles.actions}><button onClick={() => { setKind(row.kind); setValue(row.data.value); setId(row.id); }}>Edit</button>
          <button disabled={saving} onClick={() => { if (confirm('Delete this entry?')) remove(row.id); }}>Delete</button></div>
      </article>)}
    </div>
  </section>;
}

export default function HealthDashboard() {
  const [tab, setTab] = useState(tabs[0]);
  const [showDiary, setShowDiary] = useState(false);
  const [date, setDate] = useState(today);
  const [period, setPeriod] = useState('weekly');
  const [dark, setDark] = useState(false);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [signedOut, setSignedOut] = useState(false);
  const query = api + '?' + new URLSearchParams({ date, period: showDiary && tab === 'Progress' ? period : 'daily' });

  useEffect(() => {
    setDark(localStorage.getItem('mayavi-health-theme') === 'dark' ||
      (!localStorage.getItem('mayavi-health-theme') && matchMedia('(prefers-color-scheme: dark)').matches));
  }, []);
  useEffect(() => {
    if (signedOut) return;
    let current = true;
    request(query).then(result => { if (current) setData({ ...result, query }); })
      .catch(error => { if (current) { setData(null); setError(error.message); } });
    return () => { current = false; };
  }, [query, refresh, signedOut]);

  useEffect(() => {
    function refreshOnReturn(event) {
      if (event.persisted || document.visibilityState === 'visible') {
        setData(null);
        setRefresh(value => value + 1);
      }
    }
    window.addEventListener('pageshow', refreshOnReturn);
    return () => window.removeEventListener('pageshow', refreshOnReturn);
  }, []);

  async function logout() {
    try {
      await request('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'logout' }) });
      setSignedOut(true);
      setData(null);
      setError('Signed out of Mayavi.');
      setNotice('');
    } catch (error) { setError(error.message); }
  }

  async function mutate(body, id) {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await request(id ? api + '?id=' + id : api, id ? { method: 'DELETE' } :
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      setRefresh(value => value + 1);
      setNotice(id ? 'Entry removed.' : 'Saved.');
      return true;
    } catch (error) {
      setError(error.message);
      if (error.status === 403) setData(null);
      return false;
    } finally { setSaving(false); }
  }
  function refreshAfterPhoto(savedDate) {
    setDate(savedDate);
    setRefresh(value => value + 1);
  }
  const active = data?.query === query ? data : null;
  if (!showDiary && !signedOut) return <main className={styles.root} data-theme={dark ? 'dark' : 'light'}>
    <div className={styles.photoShell}>
      <header className={styles.top}><a href="/">← Mayavi</a></header>
      <div className={styles.photoUpload}>
        <PhotoCalories date={date} setDate={value => { setError(''); setDate(value); }} onSaved={refreshAfterPhoto}/>
      </div>
      <SavedFoodLog data={active} date={date} error={error}/>
      <button type="button" className={styles.diaryLink} onClick={() => { setTab(tabs[0]); setShowDiary(true); }}>Open health diary</button>
    </div>
  </main>;

  const day = active?.report.at(-1);
  const target = active?.profile?.targets.calories;
  const weight = active?.latestWeight ?? active?.profile?.currentWeight;
  const calc = estimates(active?.profile, weight);
  return <main className={styles.root} data-theme={dark ? 'dark' : 'light'}>
    <div className={styles.shell}>
      <header className={styles.top}>
        <a href="/">← Mayavi</a>
        <div className={styles.actions}>{!signedOut && <button type="button" onClick={() => { setShowDiary(false); setError(''); }}>Photo calorie counter</button>}{data && <button type="button" onClick={logout}>Sign out</button>}
        <button type="button" onClick={() => {
          setDark(!dark);
          localStorage.setItem('mayavi-health-theme', dark ? 'light' : 'dark');
        }}>{dark ? 'Light mode' : 'Dark mode'}</button></div>
      </header>
      <div className={styles.hero}>
        <div><p className={styles.brand}>MAYAVI HEALTH</p><h1>Health Diary</h1></div>
        {data && <Field name="Diary date" type="date" value={date} onChange={value => { if (value) { setDate(value); setError(''); setNotice(''); } }}/>}
      </div>
      {error && <p role="alert" className={styles.alert}>{error}</p>}
      {notice && <p role="status" className={styles.notice}>{notice}</p>}
      {!data && !error && <p role="status">Loading Mayavi Health…</p>}
      {!data && error && <a href="/">Return to Mayavi sign-in</a>}
      {data && <nav aria-label="Mayavi Health pages" className={styles.tabs}>{tabs.map(name =>
        <button key={name} type="button" aria-current={tab === name ? 'page' : undefined} onClick={() => { setTab(name); setError(''); setNotice(''); }}>{name}</button>)}</nav>}
      {data && !active && <p role="status">Loading selected dates…</p>}
      {active && <>
        {(tab === 'Diary' || tab === 'Activity') && <div className={styles.stack}>
          <div className={styles.stats}>
            {[['Daily calories', number(day.calories, 0), 'kcal'], ['Target', number(target, 0), 'kcal'],
              ['Remaining', number(target == null || day.calories == null ? null : target - day.calories, 0), 'kcal'],
              ['Water', number(day.water), 'ml' + (active.profile?.waterTarget ? ' / ' + number(active.profile.waterTarget) + ' ml' : '')]].map(([name, value, unit]) =>
              <article key={name}><span>{name}</span><strong>{value}</strong><small>{unit}</small></article>)}
          </div>
          {tab === 'Diary' && <section className={styles.card}><h2>Daily nutrition</h2><p className={styles.muted}>Estimated values{day.incomplete ? ' · Some nutrients are missing from logged foods' : ''}</p>
            <div className={styles.formGrid}>{nutritionFields.slice(1).map(([key, [name, unit]]) => <div key={key}>
              <small>{name}</small><div><strong>{number(day[key])} {unit}</strong>
                {active.profile?.targets[key] != null && <small> / {number(active.profile.targets[key])} {unit}</small>}</div>
            </div>)}</div></section>}
          {tab === 'Activity' && <section className={styles.card}><h2>Body and daily activity</h2>
            <div className={styles.formGrid}>
              {[['Weight', weight, 'kg'], ['Target weight', active.profile?.targetWeight, 'kg'], ['BMI', calc.bmi, 'kg/m²'],
                ['Estimated BMR', calc.bmr, 'kcal/day'], ['Estimated TDEE', calc.tdee, 'kcal/day'],
                ...Object.entries(metrics).filter(([key]) => !['weight', 'water'].includes(key)).map(([key, value]) => [value[0], day[key], value[1]])].map(([name, value, unit]) =>
                <div key={name}><small>{name}</small><div><strong>{number(value)} {unit}</strong></div></div>)}
            </div></section>}
        </div>}
        {tab === 'Diary' && <Diary key={date} data={active} date={date} onSave={mutate} onPhotoSaved={refreshAfterPhoto} remove={id => mutate(null, id)} setError={setError} saving={saving}/>}
        {tab === 'Activity' && <Activity key={date} data={active} date={date} onSave={mutate} remove={id => mutate(null, id)} saving={saving}/>}
        {tab === 'Progress' && <Progress data={active} date={date} period={period} setPeriod={setPeriod}/>}
        {tab === 'Foods' && <Foods foods={active.foods} onSave={mutate} remove={id => mutate(null, id)} setError={setError} saving={saving}/>}
        {tab === 'Profile' && <Profile initial={active.profile} onSave={mutate} saving={saving}/>}
      </>}
    </div>
  </main>;
}
