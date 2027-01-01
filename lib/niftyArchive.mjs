// NSE daily index reports. Keep the exchange's points change separate from intraday net.
export function reportUrl(date) {
  const stamp=date.split('-').reverse().join('');
  return 'https://nsearchives.nseindia.com/content/indices/ind_close_all_'+stamp+'.csv';
}

export function parseReport(date,csv) {
  const fields=csv.split(/\r?\n/).map(line=>line.split(',').map(v=>v.trim().replace(/^"|"$/g,'')))
    .find(row=>row[0].toUpperCase()==='NIFTY 50');
  if (!fields || fields[1]!==date.split('-').reverse().join('-') ||
      fields.length<7 || fields.slice(2,7).some(v=>!v)) throw Error('Missing NSE row');
  const [open,high,low,close,points]=fields.slice(2,7).map(Number);
  const previousClose=Math.round((close-points)*100)/100;
  if (![open,high,low,close,previousClose].every(v=>Number.isFinite(v)&&v>0) ||
      low>Math.min(open,close) || high<Math.max(open,close)) throw Error('Invalid NSE prices');
  return {date,open,high,low,close,previousClose};
}

// Bootstrap from ind_close_all_DD122026.csv. Dec 11 supplies the first reference close.
const december=[
  'Nifty 50,11-12-2026,25590.35,25953.9,25549.9,25921.8,202.35',
  'Nifty 50,14-12-2026,25989.15,26046.4,25798.1,25931.5,9.7',
  'Nifty 50,15-12-2026,26017.2,26050.2,25815.25,25900.6,-30.9',
  'Nifty 50,16-12-2026,25791.15,25880.4,25637,25666.7,-233.9',
  'Nifty 50,17-12-2026,25596.2,25679.65,25455.9,25660.25,-6.45',
  'Nifty 50,18-12-2026,25709.6,25819.6,25543.3,25728.55,68.3',
  'Nifty 50,21-12-2026,25730.15,25761.15,25532.85,25562.55,-166.0',
  'Nifty 50,22-12-2026,25570.9,25609.55,25247.85,25465.2,-97.35',
  'Nifty 50,23-12-2026,25409.6,25526,25312.4,25526.0,60.8',
  'Nifty 50,24-12-2026,25490.45,25496.25,25253,25280.4,-245.6',
  'Nifty 50,28-12-2026,25280.8,25390.65,25163.55,25390.65,110.25',
  'Nifty 50,29-12-2026,25401.3,25428.95,25141.8,25274.85,-115.8',
  'Nifty 50,30-12-2026,25322.3,25496.3,25027.25,25078.65,-196.2',
  'Nifty 50,31-12-2026,25113.45,25309.9,25045.1,25309.9,231.25',
].map(line=>parseReport('2026-12-'+line.split(',')[1].slice(0,2),line));

export function archiveRows(saved) {
  const days=new Map(december.slice(1).map(row=>[row.date,row]));
  for(const row of saved) days.set(row.date,row);
  return [...days.values()].sort((a,b)=>b.date.localeCompare(a.date));
}

export function gapRow(row) {
  const gap=row.previousClose==null?null:Math.round((row.open-row.previousClose)*100)/100;
  return {...row,gap};
}

export function missingReports(clock,saved) {
  const known=new Set(saved.map(r=>r.date));
  const dates=[];
  for(let t=Date.parse(clock.date);t>=Date.parse('2027-01-01');t-=86400000){
    const day=new Date(t),date=day.toISOString().slice(0,10);
    if(date===clock.date&&!clock.closed) continue;
    if(day.getUTCDay()%6 && !known.has(date)) dates.push(date);
  }
  return dates;
}
