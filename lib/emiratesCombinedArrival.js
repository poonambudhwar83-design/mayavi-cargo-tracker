import { airportTimeZone } from './exportIst.js';
import { partKg } from './arrivalWeights.js';

export function emiratesCombinedArrival(row, parts = row.partShipments || [], mawb = row.mawb) {
  const destination = String(row.destination || '').trim().toUpperCase();
  if (!/^176\d{8}$/.test(String(mawb || '').replace(/\D/g, '')) ||
      airportTimeZone(destination) !== 'Asia/Kolkata' || !Array.isArray(parts) || parts.length < 2) return null;

  const first = parts[0];
  const flight = part => String(part?.emiratesArrivalFlight || '').replace(/[\s-]+/g, '').toUpperCase().replace(/^EK0+(?=\d)/, 'EK');
  const flightNo = flight(first);
  const date = first?.arrivalDate;
  const time = first?.arrivalTime;
  if (!/^EK\d{1,4}[A-Z]?$/.test(flightNo) || !/^20\d\d-\d\d-\d\d$/.test(date) ||
      !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;

  const pieces = Number(row.totalPieces || row.masterPieces || first.totalPieces);
  const keys = new Set();
  const quantities = new Set();
  let arrivedPieces = 0;
  let weight = 0;
  for (const part of parts) {
    const key = part?.partKey || part?.partId;
    const count = Number(part?.pieces);
    const kg = partKg(part?.weight);
    const quantity = count + '|' + kg;
    if (!key || keys.has(key) || quantities.has(quantity) || part.arrivalIsActual !== true || part.arrivalEstimate === true ||
        part.status !== 'ARRIVED' || part.emiratesArrivalAirport !== destination ||
        flight(part) !== flightNo || part.arrivalDate !== date || part.arrivalTime !== time ||
        !Number.isSafeInteger(count) || count <= 0 || kg === null || kg <= 0) return null;
    keys.add(key);
    quantities.add(quantity);
    arrivedPieces += count;
    weight += kg;
  }
  if (!Number.isSafeInteger(pieces) || arrivedPieces !== pieces || Number(row.pendingPieces) > 0) return null;
  return { arrivalDate: date, arrivalTime: time, arrivalIsActual: true, arrivalEstimate: false,
    flightNo: first.emiratesArrivalFlight, pieces, weight: Number(weight.toFixed(4)), status: 'ARRIVED' };
}
