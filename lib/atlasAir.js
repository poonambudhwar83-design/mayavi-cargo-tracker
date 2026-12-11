import { airlineForMawb, normalizeMawb } from './airlines.js';
import { launchBrowser } from './browserTracker.js';
import { normalizeShipmentTimesToIst } from './exportIst.js';

const tracker = 'https://jumpseat.atlasair.com/aa/tracktracehtml/TrackTrace.html';
const airport = value => /^[A-Z]{3}$/.test(value || '') ? value : '';
const positive = value => Number(String(value || '').replaceAll(',', '')) > 0
  ? String(value).replaceAll(',', '') : '';

function eventTime(value = '') {
  const iso = value.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})[ T]/);
  const us = value.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\s/);
  const [, year, month, day] = iso || (us ? [null, us[3], us[1], us[2]] : []);
  const clock = value.match(/\b(\d{1,2}):([0-5]\d)(?::[0-5]\d)?\s*(AM|PM)?/i);
  if (!year || !clock || Number(clock[1]) > 23) return null;
  let hours = Number(clock[1]);
  if (clock[3]) hours = hours % 12 + (clock[3].toUpperCase() === 'PM' ? 12 : 0);
  return {
    date: year + '-' + month.padStart(2, '0') + '-' + day.padStart(2, '0'),
    time: String(hours).padStart(2, '0') + ':' + clock[2],
  };
}

export function parseAtlasTracking(mawb, result) {
  const airline = airlineForMawb(mawb);
  if (!mawb.startsWith('369-') || normalizeMawb(result.awb) !== mawb) return null;
  const [from, to, count, kg] = result.summary || [];
  const origin = airport(from);
  const destination = airport(to);
  const pieces = positive(count);
  const weight = positive(String(kg || '').replace(/\s*KG\s*$/i, ''));
  const events = (result.events || []).flatMap(([station, , code, timestamp, description, eventPieces]) => {
    const movement = eventTime(timestamp);
    return movement && airport(station) && /^(BKD|RCS|MAN|DEP|ARR|RCF|DLV)$/.test(code)
      ? [{ station, code, description, pieces: positive(eventPieces), ...movement }] : [];
  }).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const arrival = events.findLast(event => event.station === destination && /^(ARR|RCF|DLV)$/.test(event.code)
    && (event.pieces ? Number(event.pieces) >= Number(pieces) && Boolean(pieces) : event.code === 'DLV'));
  const departure = events.findLast(event => event.station === origin && event.code === 'DEP');
  const booked = events.find(event => /^(BKD|RCS)$/.test(event.code));
  const flightNo = (result.bookings || []).map(row => String(row[1] || '').replaceAll(' ', ''))
    .find(value => /^5Y\d{1,4}$/.test(value)) || '';
  if (!events.length && !(origin && destination && (pieces || weight))) return null;
  const status = arrival?.code === 'DLV' ? 'DELIVERED' : arrival ? 'ARRIVED'
    : events.some(event => /^(DEP|ARR|RCF)$/.test(event.code)) ? 'IN TRANSIT'
    : events.some(event => event.code === 'MAN') ? 'MANIFESTED' : 'BOOKED';
  return normalizeShipmentTimesToIst({
    mawb, carrierCode: airline.iata, airlineName: airline.name, officialTracker: airline.url,
    source: 'Atlas Air official Track & Trace', origin, destination, pieces, bags: pieces, weight,
    status, sourceStatus: events.at(-1)?.code || '', flightNo,
    ...(booked && { bookingDate: booked.date }),
    ...(departure && { departureDate: departure.date, departureTime: departure.time,
      departureOrigin: origin, departureIsActual: true, departureTimeZone: 'LOCAL' }),
    ...(arrival && { arrivalDate: arrival.date, arrivalTime: arrival.time,
      arrivalIsActual: true, arrivalTimeZone: 'LOCAL' }),
  });
}

export async function trackAtlasAir(mawb) {
  const url = new URL(tracker);
  const [prefix, serial] = mawb.split('-');
  url.search = new URLSearchParams({ pe: prefix, se: serial });
  let browser;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage();
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForFunction(() => {
      const rows = document.querySelectorAll('#tblAWBInfo tbody tr');
      return Boolean(document.querySelector('#lblAWBNo')?.textContent.trim() && rows.length > 1)
        || Boolean(document.querySelector('#lblMAwbError')?.textContent.trim());
    }, { timeout: 16000 });
    const result = await page.evaluate(() => {
      const rows = selector => [...document.querySelectorAll(selector)].map(row =>
        [...row.cells].map(cell => cell.innerText.trim()));
      return {
        awb: document.querySelector('#lblAWBNo')?.innerText || '',
        summary: rows('#tblAWBInfo tbody tr').find(row => row[0] !== 'Origin' && row.length === 4),
        events: rows('#tblStatusInfo tbody tr'),
        bookings: rows('#tblBookingInfo tbody tr'),
      };
    });
    const shipment = parseAtlasTracking(mawb, result);
    return shipment ? { ok: true, shipment } : { ok: false, reason: 'Atlas Air returned no verified shipment for this MAWB.' };
  } catch {
    return { ok: false, reason: 'Atlas Air official tracking did not return a verified shipment.' };
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}
