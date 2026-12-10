const FIVE_MINUTES = 5 * 60_000;

function validOhlc(row) {
  if (!Array.isArray(row)) return false;
  const [open, high, low, close] = row.slice(1, 5);
  return [open, high, low, close].every(Number.isFinite) &&
    Math.min(open, close) >= low && Math.max(open, close) <= high;
}

export function completedCandleMomentum(rows, sessionStart, now, minutes) {
  const width = minutes * 60_000;
  const end = sessionStart + Math.floor((now - sessionStart) / width) * width;
  const start = end - width;
  const unavailable = { known:false, ce:false, pe:false };
  if (!Number.isFinite(start) || start < sessionStart) return unavailable;

  const bucket = rows.filter(row => {
    const stamp = Date.parse(row?.[0]);
    return stamp >= start && stamp < end;
  });
  if (bucket.length !== width / FIVE_MINUTES ||
      !bucket.every((row, index) => Date.parse(row[0]) === start + index * FIVE_MINUTES && validOhlc(row))) {
    return unavailable;
  }
  const open = bucket[0][1], close = bucket.at(-1)[4];
  const high = Math.max(...bucket.map(row => row[2]));
  const low = Math.min(...bucket.map(row => row[3]));
  const range = high - low, body = close - open;
  if (range <= 0) return unavailable;
  return {
    known:true,
    ce:body >= range / 2 && close >= high - range / 4,
    pe:-body >= range / 2 && close <= low + range / 4
  };
}
