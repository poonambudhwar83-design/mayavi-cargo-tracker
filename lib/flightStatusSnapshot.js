import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';
import { localAirportTimeToIst } from './exportIst.js';

const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const pad=v=>String(v).padStart(2,'0');

function displayDate(ymd=''){
  const m=String(ymd).match(/^(20\d{2})-(\d{2})-(\d{2})$/);if(!m)return'';
  return `${MONTHS[Number(m[2])-1]} ${Number(m[3])}`;
}
function normalizeTime(v=''){
  const s=String(v).trim().toUpperCase();
  let m=s.match(/\b(\d{1,2}):(\d{2})\s*([AP]M)\b/);
  if(m){let h=Number(m[1]);if(m[3]==='PM'&&h!==12)h+=12;if(m[3]==='AM'&&h===12)h=0;return `${pad(h)}:${m[2]}`;}
  m=s.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);return m?`${pad(m[1])}:${m[2]}`:'';
}
function escapeRx(s=''){return String(s).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');}
const TIME_RX='(\\d{1,2}:\\d{2}(?:\\s*[AP]M)?)';

function parseTripText(text,{flightNo,origin,destination,date}){
  const flat=String(text||'').replace(/\s+/g,' ').trim();
  const label=displayDate(date);if(!label)return null;
  const depWindowRx=new RegExp(`${escapeRx(label)}[\\s\\S]{0,1100}?\\b${escapeRx(origin)}\\b[\\s\\S]{0,850}`,'i');
  let depWindow=(flat.match(depWindowRx)||[])[0]||'';
  if(depWindow&&destination){
    const withDestination=new RegExp(`\\b${escapeRx(destination)}\\b`,'i').test(depWindow);
    const withFlight=new RegExp(`\\b${escapeRx(flightNo)}\\b`,'i').test(depWindow);
    if(!withDestination&&!withFlight)depWindow='';
  }
  if(depWindow){
    const depMatch=depWindow.match(/(?:DEPARTED|DEPARTURE|ACTUAL DEPARTURE|SCHEDULED DEPARTURE)[\\s:–-]{0,30}(\\d{1,2}:\\d{2}(?:\\s*[AP]M)?)/i)
      ||depWindow.match(/(\\d{1,2}:\\d{2}(?:\\s*[AP]M)?)[\\s\\S]{0,45}?(?:DEPARTED|DEPARTURE)/i);
    const departureTime=normalizeTime(depMatch?.[1]||'');
    if(departureTime){
      const actuallyDeparted=/\\bDEPARTED\\b|ACTUAL DEPARTURE/i.test(depWindow);
      return{status:actuallyDeparted?'DEPARTED':'SCHEDULED',departureDate:date,departureTime,departureIsActual:actuallyDeparted,source:'Flight-status departure snapshot',debugPattern:'TARGET_DATE_DEPARTURE',debugSnippet:depWindow.slice(0,900)};
    }
  }
  const l=escapeRx(label),o=escapeRx(origin),d=escapeRx(destination),f=escapeRx(flightNo);
  const rowRx=new RegExp(`${l}[\\s\\S]{0,280}?\\b${o}\\b[\\s\\S]{0,220}?\\b${d}\\b([\\s\\S]{0,260}?)\\bARRIVED\\b`,'i');
  const row=flat.match(rowRx);
  if(row){
    const times=[...row[0].matchAll(/\b(\d{1,2}:\d{2}(?:\s*[AP]M)?)\b/gi)].map(m=>normalizeTime(m[1])).filter(Boolean);
    if(times.length>=2)return{status:'ARRIVED',arrivalDate:date,arrivalTime:times[times.length-1],arrivalIsActual:true,source:'Flight-status screenshot fallback',debugPattern:'HISTORY_ROW',debugSnippet:row[0].slice(0,900)};
  }
  const cardRx=new RegExp(`${l}[\\s\\S]{0,220}?\\bARRIVED\\b[\\s\\S]{0,520}?\\b${o}\\b[\\s\\S]{0,300}?\\b${d}\\b[\\s\\S]{0,120}?${TIME_RX}`,'i');
  const card=flat.match(cardRx);
  if(card){const arrivalTime=normalizeTime(card[1]);if(arrivalTime)return{status:'ARRIVED',arrivalDate:date,arrivalTime,arrivalIsActual:true,source:'Flight-status screenshot fallback',debugPattern:'DATED_ARRIVED_CARD',debugSnippet:card[0].slice(0,900)};}
  const upper=flat.toUpperCase(),target=label.toUpperCase(),starts=[];let p=upper.indexOf(target);
  while(p>=0){starts.push(p);p=upper.indexOf(target,p+target.length);if(starts.length>30)break;}
  const candidates=[];
  for(const i of starts){
    const c=flat.slice(Math.max(0,i-80),Math.min(flat.length,i+900));
    if(!/\bARRIVED\b|HAS ARRIVED|LANDED/i.test(c))continue;
    if(!new RegExp(`\\b${o}\\b`,'i').test(c)||!new RegExp(`\\b${d}\\b`,'i').test(c))continue;
    const beforeArrived=c.split(/\bARRIVED\b/i)[0]||'';
    const times=[...beforeArrived.matchAll(/\b(\d{1,2}:\d{2}(?:\s*[AP]M)?)\b/gi)].map(m=>normalizeTime(m[1])).filter(Boolean);
    if(times.length>=2)candidates.push({arrivalTime:times[times.length-1],score:(new RegExp(`\\b${f}\\b`,'i').test(c)?3:0)+6,snippet:c.slice(0,900)});
  }
  if(candidates.length){candidates.sort((a,b)=>b.score-a.score);return{status:'ARRIVED',arrivalDate:date,arrivalTime:candidates[0].arrivalTime,arrivalIsActual:true,source:'Flight-status screenshot fallback',debugPattern:'TARGET_DATE_HISTORY_SNIPPET',debugSnippet:candidates[0].snippet};}
  return null;
}

function cleanHtml(s=''){
  return String(s||'').replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/\s+/g,' ').trim();
}
function plusDays(date='',days=1){
  const m=String(date||'').match(/^(20\d{2})-(\d{2})-(\d{2})$/);if(!m)return date;
  const d=new Date(Date.UTC(Number(m[1]),Number(m[2])-1,Number(m[3])+days));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())}`;
}
function scheduleArrivalDate(date='',departureTime='',arrivalTime='',origin='',destination=''){
  if(!date||!departureTime||!arrivalTime||!origin||!destination)return date;
  const dep=localAirportTimeToIst(date,departureTime,origin);
  let arrDate=date,arr=localAirportTimeToIst(arrDate,arrivalTime,destination);
  if(!dep||!arr)return date;
  const depStamp=Date.parse(`${dep.date}T${dep.time}:00Z`);
  let arrStamp=Date.parse(`${arr.date}T${arr.time}:00Z`);
  if(Number.isFinite(depStamp)&&Number.isFinite(arrStamp)&&arrStamp<depStamp){
    arrDate=plusDays(date,1);
  }
  return arrDate;
}
async function routeScheduleFallback({flightNo='',date='',origin='',destination=''}){
  const f=String(flightNo||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  const o=String(origin||'').toUpperCase(),d=String(destination||'').toUpperCase();
  const dm=String(date||'').match(/^(20\d{2})-(\d{2})-(\d{2})$/);
  const fm=f.match(/^([A-Z0-9]{2})0*(\d{1,4})$/);
  if(!fm||!dm||!/^[A-Z]{3}$/.test(o)||!/^[A-Z]{3}$/.test(d))return null;
  const url=`https://2lnr.com/routes/${o.toLowerCase()}-${d.toLowerCase()}`;
  try{
    const r=await fetch(url,{headers:{'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/149 Safari/537.36','accept':'text/html,application/xhtml+xml','accept-language':'en-US,en;q=0.9'},cache:'no-store',redirect:'follow',signal:AbortSignal.timeout(9000)});
    if(!r.ok)return null;
    const plain=cleanHtml(await r.text());
    const month=MONTHS[Number(dm[2])-1],day=Number(dm[3]);
    const dateRx=`(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)?\\s*,?\\s*${escapeRx(month)}\\s+${day}(?:\\s+${dm[1]})?`;
    const flightRx=`${escapeRx(fm[1])}\\s*0*${Number(fm[2])}`;
    const rowRx=new RegExp(`${dateRx}[\\s\\S]{0,100}?\\b${flightRx}\\b[\\s\\S]{0,120}?(\\d{1,2}:\\d{2})[\\s\\S]{0,70}?(\\d{1,2}:\\d{2})`,'i');
    const row=plain.match(rowRx);if(!row)return null;
    const departureTime=normalizeTime(row[1]),arrivalTime=normalizeTime(row[2]);
    if(!departureTime||!arrivalTime)return null;
    const arrivalDate=scheduleArrivalDate(date,departureTime,arrivalTime,o,d);
    return{
      status:'SCHEDULED',
      departureDate:date,
      departureTime,
      departureIsActual:false,
      departureOrigin:o,
      departureDestination:d,
      departureTimeZone:'LOCAL',
      scheduledArrivalDate:arrivalDate,
      scheduledArrivalTime:arrivalTime,
      scheduledArrivalTimeZone:'LOCAL',
      arrivalDate,
      arrivalTime,
      arrivalIsActual:false,
      arrivalTimeZone:'LOCAL',
      arrivalTimeSource:'Published route schedule (airport local time)',
      source:'Published route schedule fallback',
      debugPattern:'ROUTE_SCHEDULE_MATCH',
      debugSnippet:row[0].slice(0,700),
      url
    };
  }catch{return null;}
}
async function flightStatsDepartureFallback({flightNo='',date='',destination='',allowBrowser=true}){
  const f=String(flightNo||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  const fm=f.match(/^([A-Z]{2})(?:0*)(\d{1,4})$/),dm=String(date||'').match(/^(20\d{2})-(\d{2})-(\d{2})$/);
  if(!fm||!dm)return null;
  const airline=fm[1],number=Number(fm[2]),wantedDestination=String(destination||'').toUpperCase();
  const targetLabel=`${pad(dm[3])}-${MONTHS[Number(dm[2])-1]}-${dm[1]}`;
  const url=`https://www.flightstats.com/v2/flight-tracker/${airline}/${number}?year=${dm[1]}&month=${Number(dm[2])}&date=${Number(dm[3])}`;
  const parsePlain=(raw='')=>{
    const plain=String(raw||'').replace(/\\s+/g,' ').trim();if(!plain)return null;
    const arrivalInfo=(()=>{
      const idx=plain.search(/Flight Arrival Times/i);if(idx<0)return{};
      const block=plain.slice(idx,idx+1200);
      const dm=block.match(/\b(\d{1,2})-([A-Z][a-z]{2})-(20\d{2})\b/i);
      const monthName=dm?dm[2].slice(0,3).toLowerCase():'';
      const monthIndex=MONTHS.findIndex(m=>m.toLowerCase()===monthName);
      const arrivalDate=dm&&monthIndex>=0?`${dm[3]}-${pad(monthIndex+1)}-${pad(dm[1])}`:'';
      const actual=normalizeTime((block.match(/Actual\s+(\d{1,2}:\d{2}(?:\s*[AP]M)?)/i)||[])[1]||'');
      const estimated=normalizeTime((block.match(/Estimated\s+(\d{1,2}:\d{2}(?:\s*[AP]M)?)/i)||[])[1]||'');
      const scheduled=normalizeTime((block.match(/Scheduled\s+(\d{1,2}:\d{2}(?:\s*[AP]M)?)/i)||[])[1]||'');
      const arrivalTime=actual||estimated||scheduled;
      if(!arrivalTime)return{};
      return{
        arrivalDate,
        arrivalTime,
        arrivalIsActual:Boolean(actual),
        arrivalEstimate:!actual,
        arrivalTimeZone:/\bIST\b/i.test(block)?'IST':'',
        arrivalTimeSource:actual?'FlightStats actual arrival':estimated?'FlightStats estimated arrival':'FlightStats scheduled arrival'
      };
    })();
    const idx=plain.search(/Flight Departure Times/i);
    const statusIdx=plain.search(/Flight Status/i);
    let departureOrigin='',departureDestination='';
    if(statusIdx>=0&&idx>statusIdx){
      const header=plain.slice(statusIdx,idx);
      const codes=[...header.matchAll(/\\b([A-Z]{3})\\b/g)].map(m=>m[1]).filter(x=>!['THE','AND','FOR','AIR'].includes(x));
      departureOrigin=codes[0]||'';departureDestination=codes[1]||'';
    }
    if(idx>=0){
      const block=plain.slice(idx,idx+1050);
      const shown=(block.match(/\\b(\\d{2}-[A-Z][a-z]{2}-20\\d{2})\\b/)||[])[1]||'';
      if(!shown||shown.toLowerCase()===targetLabel.toLowerCase()){
        const actual=normalizeTime((block.match(/Actual\\s+(\\d{1,2}:\\d{2}(?:\\s*[AP]M)?)/i)||[])[1]||'');
        const estimated=normalizeTime((block.match(/Estimated\\s+(\\d{1,2}:\\d{2}(?:\\s*[AP]M)?)/i)||[])[1]||'');
        const scheduled=normalizeTime((block.match(/Scheduled\\s+(\\d{1,2}:\\d{2}(?:\\s*[AP]M)?)/i)||[])[1]||'');
        const departureTime=actual||estimated||scheduled;
        if(departureTime&&(!wantedDestination||!departureDestination||departureDestination===wantedDestination)){
          return{status:actual?'DEPARTED':'SCHEDULED',departureDate:date,departureTime,departureIsActual:Boolean(actual),departureOrigin,departureDestination:departureDestination||wantedDestination,...arrivalInfo,source:'FlightStats departure fallback',debugPattern:'FLIGHTSTATS_DEPARTURE',debugSnippet:block.slice(0,900)};
        }
      }
    }
    const sectionRx=new RegExp(`Flights for [A-Za-z]+,\\\\s*${escapeRx(targetLabel)}([\\\\s\\\\S]{0,1200}?)(?=Flights for [A-Za-z]+,|$)`,'i');
    const section=(plain.match(sectionRx)||[])[1]||'';
    if(section){
      let row=null;
      if(wantedDestination){
        const destRx=new RegExp(`(\\\\d{1,2}:\\\\d{2})\\\\s+(?:[+-]\\\\d{2}\\\\s+)?([A-Z]{3})\\\\s+[A-Za-zÀ-ÿ .'-]{1,55}?\\\\s+${escapeRx(wantedDestination)}\\\\s+[A-Za-zÀ-ÿ .'-]{1,55}?\\\\s+(\\\\d{1,2}:\\\\d{2})`,'i');
        const m=section.match(destRx);if(m)row={departureTime:normalizeTime(m[1]),departureOrigin:m[2],departureDestination:wantedDestination,scheduledArrivalTime:normalizeTime(m[3]),snippet:m[0]};
      }
      if(!row){
        const m=section.match(/(\\d{1,2}:\\d{2})\\s+(?:[+-]\\d{2}\\s+)?([A-Z]{3})\\s+[A-Za-zÀ-ÿ .'-]{1,55}?\\s+([A-Z]{3})\\s+[A-Za-zÀ-ÿ .'-]{1,55}?\\s+(\\d{1,2}:\\d{2})/i);
        if(m)row={departureTime:normalizeTime(m[1]),departureOrigin:m[2],departureDestination:m[3],scheduledArrivalTime:normalizeTime(m[4]),snippet:m[0]};
      }
      if(row?.departureTime)return{status:'SCHEDULED',departureDate:date,departureTime:row.departureTime,departureIsActual:false,departureOrigin:row.departureOrigin||'',departureDestination:row.departureDestination||wantedDestination,scheduledArrivalDate:row.scheduledArrivalTime?date:(arrivalInfo.arrivalDate||''),scheduledArrivalTime:row.scheduledArrivalTime||arrivalInfo.arrivalTime||'',...arrivalInfo,source:'FlightStats dated schedule fallback',debugPattern:'FLIGHTSTATS_DATED_SCHEDULE',debugSnippet:row.snippet||section.slice(0,900)};
    }
    return null;
  };
  try{
    const r=await fetch(url,{headers:{'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/149 Safari/537.36','accept':'text/html,application/xhtml+xml','accept-language':'en-US,en;q=0.9'},cache:'no-store',redirect:'follow',signal:AbortSignal.timeout(10000)});
    if(r.ok){const parsed=parsePlain(cleanHtml(await r.text()));if(parsed)return{...parsed,url};}
  }catch{}
  if(allowBrowser){
    let browser;
    try{
      browser=await launch();const page=await browser.newPage();
      await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/149 Safari/537.36');
      await page.goto(url,{waitUntil:'domcontentloaded',timeout:18000});
      await new Promise(r=>setTimeout(r,1800));
      const plain=await page.evaluate(()=>document.body?.innerText||'').catch(()=> '');
      const parsed=parsePlain(plain);if(parsed)return{...parsed,url,source:`${parsed.source} (browser)`};
    }catch{}finally{try{if(browser)await browser.close()}catch{}}
  }
  return null;
}

function parseFr24BrowserHistory(text='',{flightNo='',date='',origin='',destination=''}={}){
  const flat=String(text||'').replace(/\s+/g,' ').trim();
  const dm=String(date||'').match(/^(20\d{2})-(\d{2})-(\d{2})$/);
  if(!flat||!dm)return null;
  const label=`${Number(dm[3])} ${MONTHS[Number(dm[2])-1]} ${dm[1]}`;
  const lower=flat.toLowerCase(),needle=label.toLowerCase();
  let at=lower.indexOf(needle);
  while(at>=0){
    const block=flat.slice(Math.max(0,at-120),Math.min(flat.length,at+900));
    const o=String(origin||'').toUpperCase(),d=String(destination||'').toUpperCase();
    if((!o||new RegExp(`\\b${escapeRx(o)}\\b`,'i').test(block))&&
       (!d||new RegExp(`\\b${escapeRx(d)}\\b`,'i').test(block))&&
       /\bLanded\b/i.test(block)){
      const landed=normalizeTime((block.match(/\bLanded\s+(\d{1,2}:\d{2})\b/i)||[])[1]||'');
      if(landed){
        return{
          status:'ARRIVED',arrivalDate:date,arrivalTime:landed,arrivalIsActual:true,
          arrivalTimeZone:/\bTIME\s+UTC\b/i.test(flat)?'UTC':'UTC',
          arrivalTimeSource:'Flightradar24 browser historical Landed time',
          departureOrigin:o,departureDestination:d,
          source:'Flightradar24 browser flight history',
          debugPattern:'FR24_BROWSER_HISTORICAL_LANDED',
          debugSnippet:block.slice(0,750)
        };
      }
    }
    at=lower.indexOf(needle,at+needle.length);
  }
  return null;
}

async function flightAwareIndigoHistory({flightNo='',date='',origin='',destination=''}){
  const raw=String(flightNo||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  const m=raw.match(/^6E0*(\d{1,4})$/),dm=String(date||'').match(/^(20\d{2})-(\d{2})-(\d{2})$/);
  if(!m||!dm)return null;
  const ident=`IGO${Number(m[1])}`;
  const wantedOrigin=String(origin||'').toUpperCase();
  const wantedDestination=String(destination||'').toUpperCase();
  const label=`${Number(dm[3])}-${MONTHS[Number(dm[2])-1]}-${dm[1]}`;
  const url=`https://www.flightaware.com/live/flight/${ident}/history`;
  try{
    const r=await fetch(url,{headers:{
      'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/149 Safari/537.36',
      'accept':'text/html,application/xhtml+xml',
      'accept-language':'en-US,en;q=0.9'
    },cache:'no-store',redirect:'follow',signal:AbortSignal.timeout(12000)});
    if(!r.ok){console.log('flightaware_indigo_history_debug',ident,date,'HTTP',r.status);return null;}
    const plain=cleanHtml(await r.text());
    const lower=plain.toLowerCase(),needle=label.toLowerCase();
    const at=lower.indexOf(needle);
    console.log('flightaware_indigo_history_debug',ident,date,'HTTP',r.status,'labelFound',at>=0,'chars',plain.length);
    if(at<0)return null;
    const block=plain.slice(Math.max(0,at-40),Math.min(plain.length,at+950));
    console.log('flightaware_indigo_row_debug',ident,date,block.slice(0,900));
    if(wantedOrigin&&!new RegExp(`\\b${escapeRx(wantedOrigin)}\\b`,'i').test(block))return null;
    if(wantedDestination&&!new RegExp(`\\b${escapeRx(wantedDestination)}\\b`,'i').test(block))return null;
    if(/Duration\s+Scheduled/i.test(block))return null;
    const ampm=(block.match(/Arrival\s+(\d{1,2}:\d{2})\s*(AM|PM)\s*([A-Z+0-9:.-]+)?/i)||[]);
    const twentyFour=(block.match(/Arrival\s+(\d{1,2}:\d{2})\s*([A-Z+0-9:.-]+)?/i)||[]);
    let arrivalTime='',zone='';
    if(ampm[1]){
      arrivalTime=normalizeTime(`${ampm[1]} ${ampm[2]}`);
      zone=String(ampm[3]||'').toUpperCase();
    }else if(twentyFour[1]){
      arrivalTime=normalizeTime(twentyFour[1]);
      zone=String(twentyFour[2]||'').toUpperCase();
    }
    if(!arrivalTime)return null;
    return{
      status:'ARRIVED',
      arrivalDate:date,
      arrivalTime,
      arrivalIsActual:true,
      arrivalTimeZone:zone==='IST'?'IST':'LOCAL',
      arrivalTimeSource:'FlightAware public historical arrival',
      departureOrigin:wantedOrigin,
      departureDestination:wantedDestination,
      source:'FlightAware public flight history',
      debugPattern:'FLIGHTAWARE_HISTORY_MATCH',
      debugSnippet:block.slice(0,750),
      url
    };
  }catch(e){
    console.log('flightaware_indigo_history_debug',ident,date,'ERROR',e?.message||String(e));
    return null;
  }
}

async function flightRadarJsonHistory({flightNo='',date='',origin='',destination='',strictIndigo=false}){
  const rawFlight=String(flightNo||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  const cleanFlight=rawFlight.replace(/^([A-Z0-9]{2})0+(\d+)$/,'$1$2');
  const dm=String(date||'').match(/^(20\d{2})-(\d{2})-(\d{2})$/);
  if(!cleanFlight||!dm)return null;
  const wantedOrigin=String(origin||'').toUpperCase();
  const wantedDestination=String(destination||'').toUpperCase();
  const url=`https://api.flightradar24.com/common/v1/flight/list.json?query=${encodeURIComponent(cleanFlight)}&fetchBy=flight&page=1&limit=100`;
  try{
    const r=await fetch(url,{headers:{
      'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/149 Safari/537.36',
      'accept':'application/json,text/plain,*/*',
      'accept-language':'en-US,en;q=0.9',
      'referer':'https://www.flightradar24.com/'
    },cache:'no-store',redirect:'follow',signal:AbortSignal.timeout(10000)});
    if(!r.ok){console.log('fr24_json_history_debug',cleanFlight,date,'HTTP',r.status);return null;}
    const data=await r.json().catch(()=>null);
    const rows=data?.result?.response?.data||data?.response?.data||data?.data||[];
    if(!Array.isArray(rows)){console.log('fr24_json_history_debug',cleanFlight,date,'NO_ROWS');return null;}
    const ymdFromEpoch=(v)=>{
      const n=Number(v||0);if(!n)return'';
      const d=new Date(n*1000);return Number.isFinite(d.getTime())?d.toISOString().slice(0,10):'';
    };
    const isoFromEpoch=(v)=>{
      const n=Number(v||0);if(!n)return'';
      const d=new Date(n*1000);return Number.isFinite(d.getTime())?d.toISOString():'';
    };
    for(const row of rows){
      const rowFlight=String(row?.flight?.iata||row?.flight?.number||row?.identification?.number?.default||row?.identification?.number?.alternative||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
      if(rowFlight&&rowFlight!==cleanFlight)continue;
      const o=String(row?.airport?.origin?.code?.iata||row?.origin?.iata||'').toUpperCase();
      const d=String(row?.airport?.destination?.code?.iata||row?.destination?.iata||'').toUpperCase();
      if(wantedOrigin&&o&&o!==wantedOrigin)continue;
      if(wantedDestination&&d&&d!==wantedDestination)continue;
      const scheduledDep=row?.time?.scheduled?.departure||row?.time?.real?.departure||row?.time?.estimated?.departure||0;
      const realArrival=row?.time?.real?.arrival||row?.time?.actual?.arrival||0;
      const estimatedArrival=row?.time?.estimated?.arrival||0;
      const scheduledArrival=row?.time?.scheduled?.arrival||0;
      const rowDate=ymdFromEpoch(scheduledDep)||ymdFromEpoch(realArrival)||ymdFromEpoch(scheduledArrival);
      // Flight date is the origin operating date. Allow one-day UTC skew for
      // late-night departures, but prefer an exact UTC date match.
      const targetMs=Date.parse(`${date}T12:00:00Z`);
      const rowMs=scheduledDep?Number(scheduledDep)*1000:Date.parse(`${rowDate}T12:00:00Z`);
      if(Number.isFinite(targetMs)&&Number.isFinite(rowMs)&&Math.abs(rowMs-targetMs)>20*3600000)continue;
      if(strictIndigo){
        const realDep=Number(row?.time?.real?.departure||row?.time?.actual?.departure||0);
        const offset=row?.airport?.origin?.timezone?.offset;
        if(!rowFlight||rowFlight!==cleanFlight||o!==wantedOrigin||d!==wantedDestination||
          !realDep||!scheduledDep||typeof offset!=='number'||!Number.isFinite(offset)||
          ymdFromEpoch(Number(scheduledDep)+offset)!==date||
          !realArrival||Number(realArrival)<realDep||Number(realArrival)*1000>Date.now())continue;
      }
      if(realArrival){
        const iso=isoFromEpoch(realArrival);
        return{
          status:'ARRIVED',
          arrivalDate:iso.slice(0,10),
          arrivalTime:iso.slice(11,16),
          arrivalIsActual:true,
          arrivalTimeZone:'UTC',
          arrivalTimeSource:'Flightradar24 structured actual arrival',
          ...(strictIndigo?{departureDate:date,departureIsActual:true}:{}),
          departureOrigin:o||wantedOrigin,
          departureDestination:d||wantedDestination,
          source:'Flightradar24 structured flight history',
          debugPattern:'FR24_JSON_ACTUAL_ARRIVAL',
          url
        };
      }
      const fallback=estimatedArrival||scheduledArrival;
      if(fallback){
        const iso=isoFromEpoch(fallback);
        return{
          status:row?.status?.generic?.status?.text||'SCHEDULED',
          arrivalDate:iso.slice(0,10),
          arrivalTime:iso.slice(11,16),
          arrivalIsActual:false,
          arrivalTimeZone:'UTC',
          arrivalTimeSource:estimatedArrival?'Flightradar24 structured estimated arrival':'Flightradar24 structured scheduled arrival',
          departureOrigin:o||wantedOrigin,
          departureDestination:d||wantedDestination,
          source:'Flightradar24 structured flight history',
          debugPattern:'FR24_JSON_ARRIVAL',
          url
        };
      }
    }
    console.log('fr24_json_history_debug',cleanFlight,date,'HTTP',r.status,'rows',rows.length,'NO_MATCH');
    return null;
  }catch(e){
    console.log('fr24_json_history_debug',cleanFlight,date,'ERROR',e?.message||String(e));
    return null;
  }
}

async function planeFinderHistoricalFallback({flightNo='',date='',origin='',destination=''}){
  const f=String(flightNo||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  const dm=String(date||'').match(/^(20\d{2})-(\d{2})-(\d{2})$/);
  const o=String(origin||'').toUpperCase(),d=String(destination||'').toUpperCase();
  if(!f||!dm||!/^[A-Z]{3}$/.test(d))return null;
  const label=`${Number(dm[3])} ${MONTHS[Number(dm[2])-1]} ${dm[1]}`;
  const url=`https://planefinder.net/data/flight/${f}`;
  try{
    const r=await fetch(url,{headers:{'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/149 Safari/537.36','accept':'text/html,application/xhtml+xml','accept-language':'en-US,en;q=0.9'},cache:'no-store',redirect:'follow',signal:AbortSignal.timeout(12000)});
    if(!r.ok){console.log('planefinder_history_debug',f,date,'HTTP',r.status,url);return null;}
    const plain=cleanHtml(await r.text());
    const lower=plain.toLowerCase(),needle=label.toLowerCase();
    console.log('planefinder_history_debug',f,date,'HTTP',r.status,'labelFound',lower.includes(needle),'chars',plain.length,'sample',plain.slice(0,500));
    let at=lower.indexOf(needle);
    while(at>=0){
      const block=plain.slice(at,Math.min(plain.length,at+650));
      const hasOrigin=!o||new RegExp(`\\b${escapeRx(o)}\\b`,'i').test(block);
      const hasDestination=new RegExp(`\\b${escapeRx(d)}\\b`,'i').test(block);
      if(hasOrigin&&hasDestination){
        const routeAt=Math.max(
          o?block.search(new RegExp(`\\b${escapeRx(o)}\\b`,'i')):-1,
          0
        );
        const destAt=block.search(new RegExp(`\\b${escapeRx(d)}\\b`,'i'));
        if(destAt>=0){
          const afterDest=block.slice(destAt+d.length,Math.min(block.length,destAt+d.length+160));
          const arr=afterDest.match(/\b(\d{1,2}:\d{2})\s*(IST|UTC|GMT|[+-]\d{2}(?::?\d{2})?)?\b/i);
          if(arr){
            return{
              status:'ARRIVED',
              arrivalDate:date,
              arrivalTime:normalizeTime(arr[1]),
              arrivalIsActual:true,
              arrivalTimeZone:'LOCAL',
              arrivalTimeSource:'Plane Finder historical actual arrival (destination local time)',
              source:'Plane Finder historical flight table',
              departureOrigin:o,
              departureDestination:d,
              debugPattern:'PLANEFINDER_HISTORY_MATCH',
              debugSnippet:block.slice(0,600),
              url
            };
          }
        }
      }
      at=lower.indexOf(needle,at+needle.length);
    }
    return null;
  }catch{return null;}
}

async function flightRadarScheduleFallback({flightNo='',date='',destination=''}){
  const f=String(flightNo||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  const dm=String(date||'').match(/^(20\d{2})-(\d{2})-(\d{2})$/);
  if(!f||!dm)return null;
  const wantedDestination=String(destination||'').toUpperCase();
  const label=`${Number(dm[3])} ${MONTHS[Number(dm[2])-1]} ${dm[1]}`;
  const urls=[
    `https://www.flightradar24.com/data/flights/${f.toLowerCase()}`,
    `https://free.flightradar24.com/data/flights/${f.toLowerCase()}`
  ];
  for(const url of urls){
    try{
      const r=await fetch(url,{headers:{'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/149 Safari/537.36','accept':'text/html,application/xhtml+xml','accept-language':'en-US,en;q=0.9'},cache:'no-store',redirect:'follow',signal:AbortSignal.timeout(12000)});
      if(!r.ok)continue;
      const plain=cleanHtml(await r.text());
      const lower=plain.toLowerCase(),needle=label.toLowerCase(),positions=[];
      let at=lower.indexOf(needle);
      while(at>=0&&positions.length<20){positions.push(at);at=lower.indexOf(needle,at+needle.length);}
      if(!positions.length)continue;
      for(let i=0;i<positions.length;i++){
        const rowStart=positions[i];
        const rowEnd=i+1<positions.length?positions[i+1]:Math.min(plain.length,rowStart+900);
        const block=plain.slice(rowStart,Math.min(rowEnd,rowStart+900));
        const route=block.match(/FROM\s+[^()]{1,80}\(([A-Z]{3})\)\s+TO\s+[^()]{1,80}\(([A-Z]{3})\)/i);
        const depOrigin=route?.[1]?.toUpperCase()||'';
        const depDestination=route?.[2]?.toUpperCase()||'';
        if(wantedDestination&&depDestination&&depDestination!==wantedDestination)continue;
        const std=normalizeTime((block.match(/\bSTD\s+(\d{1,2}:\d{2})\b/i)||[])[1]||'');
        const atd=normalizeTime((block.match(/\bATD\s+(\d{1,2}:\d{2})\b/i)||[])[1]||'');
        const sta=normalizeTime((block.match(/\bSTA\s+(\d{1,2}:\d{2})\b/i)||[])[1]||'');
        const landed=normalizeTime((block.match(/\bLanded\s+(\d{1,2}:\d{2})\b/i)||[])[1]||'')
          ||normalizeTime((block.match(/\b(\d{1,2}:\d{2})\s+Landed\b/i)||[])[1]||'');
        if(!(std||atd||sta||landed))continue;
        return{
          status:landed?'ARRIVED':atd?'DEPARTED':'SCHEDULED',
          departureDate:date,
          departureTime:atd||std,
          departureIsActual:Boolean(atd),
          departureOrigin:depOrigin,
          departureDestination:depDestination||wantedDestination,
          departureTimeZone:'UTC',
          scheduledArrivalDate:date,
          scheduledArrivalTime:sta,
          scheduledArrivalTimeZone:'UTC',
          arrivalDate:date,
          arrivalTime:landed||sta,
          arrivalIsActual:Boolean(landed),
          arrivalTimeZone:'UTC',
          arrivalTimeSource:landed?'Flightradar24 historical Landed time (UTC)':'Flightradar24 published flight schedule (UTC)',
          source:landed?'Flightradar24 historical flight status (UTC)':'Flightradar24 published flight schedule (UTC)',
          debugPattern:landed?'FLIGHTRADAR24_HISTORICAL_LANDED':'FLIGHTRADAR24_SCHEDULE_MATCHED_LEG',
          debugSnippet:block.slice(0,700),
          url
        };
      }
    }catch{}
  }
  return null;
}

async function flightInfoScheduleFallback({flightNo='',date='',destination=''}){
  const f=String(flightNo||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  const dm=String(date||'').match(/^(20\\d{2})-(\\d{2})-(\\d{2})$/);if(!f||!dm)return null;
  const fm=f.match(/^([A-Z]{2})(?:0*)(\\d{1,4})$/);
  const flightInfoCode=fm?`${fm[1]}${Number(fm[2])}`:f;
  const wantedDestination=String(destination||'').toUpperCase();
  const month=MONTHS[Number(dm[2])-1],label=`${Number(dm[3])} ${month} ${dm[1]}`;
  const url=`https://www.flight.info/${flightInfoCode}`;
  const parsePlain=(raw='')=>{
    const plain=String(raw||'').replace(/\\s+/g,' ').trim();if(!plain)return null;
    const rx=new RegExp(`${escapeRx(label)}\\s+(\\d{1,2}:\\d{2})\\s+[^()]{0,90}\\(([A-Z]{3})\\)\\s+[^()]{0,90}\\(([A-Z]{3})\\)`,'ig');
    // The same flight number can operate multiple legs on one date.
    // Scan every dated row and select the row for the requested destination.
    for(const m of plain.matchAll(rx)){
      const departureTime=normalizeTime(m[1]);
      const departureOrigin=String(m[2]||'').toUpperCase();
      const departureDestination=String(m[3]||'').toUpperCase();
      if(!departureTime)continue;
      if(wantedDestination&&departureDestination!==wantedDestination)continue;

      // The dated "Upcoming scheduled flights" row exposes the correct
      // operating date + departure time, but not always the arrival time.
      // Match that departure time against the active route schedule above
      // (e.g. 10:50 Hanoi(HAN) 17:50 London(LHR)).
      let scheduledArrivalTime='';
      const pairRx=new RegExp(
        `${escapeRx(departureTime)}\\s+[^()]{0,120}\\(${escapeRx(departureOrigin)}\\)[^0-9]{0,40}(\\d{1,2}:\\d{2})\\s+[^()]{0,120}\\(${escapeRx(departureDestination)}\\)`,
        'i'
      );
      const pair=plain.match(pairRx);
      if(pair)scheduledArrivalTime=normalizeTime(pair[1]);

      return{
        status:'SCHEDULED',
        departureDate:date,
        departureTime,
        departureIsActual:false,
        departureOrigin,
        departureDestination,
        scheduledArrivalDate:date,
        scheduledArrivalTime,
        scheduledArrivalTimeZone:'',
        arrivalDate:scheduledArrivalTime?date:'',
        arrivalTime:scheduledArrivalTime,
        arrivalIsActual:false,
        arrivalTimeZone:'',
        arrivalTimeSource:scheduledArrivalTime?'Flight.info active route schedule':'',
        source:'Flight.info dated schedule fallback',
        debugPattern:scheduledArrivalTime?'FLIGHTINFO_DATED_ROUTE_WITH_ARRIVAL':'FLIGHTINFO_DATED_SCHEDULE_MATCHED_LEG',
        debugSnippet:(scheduledArrivalTime?pair?.[0]:m[0])?.slice(0,500)||''
      };
    }
    if(f.startsWith('TK')){
      const currentRx=/(\\d{1,2}:\\d{2})\\s+([A-Za-zÀ-ÿ .'-]{2,55})\\s*\\(([A-Z]{3})\\)\\s+(\\d{1,2}:\\d{2})\\s+([A-Za-zÀ-ÿ .'-]{2,55})\\s*\\(([A-Z]{3})\\)/g;
      for(const row of plain.matchAll(currentRx)){
        if(wantedDestination&&row[6].toUpperCase()!==wantedDestination)continue;
        const departureTime=normalizeTime(row[1]);if(!departureTime)continue;
        return{status:'SCHEDULED',departureDate:date,departureTime,departureIsActual:false,departureOrigin:row[3].toUpperCase(),departureDestination:row[6].toUpperCase(),source:'Flight.info active Turkish schedule fallback',debugPattern:'FLIGHTINFO_ACTIVE_TURKISH_SCHEDULE',debugSnippet:row[0].slice(0,500)};
      }
    }
    return null;
  };
  try{
    const r=await fetch(url,{headers:{'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/149 Safari/537.36','accept':'text/html,application/xhtml+xml','accept-language':'en-US,en;q=0.9'},cache:'no-store',redirect:'follow',signal:AbortSignal.timeout(10000)});
    if(r.ok){const parsed=parsePlain(cleanHtml(await r.text()));if(parsed)return{...parsed,url};}
  }catch{}
  return null;
}

async function cxFlightStatsFallback({flightNo='',origin='',destination='',date=''}){
  const f=String(flightNo||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  const fm=f.match(/^CX0*(\d{2,4})$/),dm=String(date||'').match(/^(20\d{2})-(\d{2})-(\d{2})$/);
  if(!fm||!dm||!origin||!destination)return null;
  const url=`https://www.flightstats.com/v2/flight-tracker/CX/${Number(fm[1])}?year=${dm[1]}&month=${Number(dm[2])}&date=${Number(dm[3])}`;
  try{
    const r=await fetch(url,{headers:{'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/149 Safari/537.36','accept':'text/html,application/xhtml+xml','accept-language':'en-US,en;q=0.9'},cache:'no-store',redirect:'follow',signal:AbortSignal.timeout(10000)});
    if(!r.ok)return null;
    const plain=cleanHtml(await r.text());
    const idx=plain.search(/Flight Arrival Times/i),block=idx>=0?plain.slice(idx,idx+1800):plain;
    const scheduled=normalizeTime((block.match(/Scheduled\s+(\d{1,2}:\d{2}(?:\s*[AP]M)?)/i)||[])[1]||'');
    const estimated=normalizeTime((block.match(/Estimated\s+(\d{1,2}:\d{2}(?:\s*[AP]M)?)/i)||[])[1]||'');
    const actual=normalizeTime((block.match(/Actual\s+(\d{1,2}:\d{2}(?:\s*[AP]M)?)/i)||[])[1]||'');
    const arrivalTime=actual||estimated||scheduled;if(!arrivalTime)return null;
    const arrived=Boolean(actual)||/\bArrived\b|\bLanded\b|Actual Arrival/i.test(plain);
    return{status:arrived?'ARRIVED':'IN TRANSIT',arrivalDate:date,arrivalTime,arrivalIsActual:Boolean(actual),source:'Cathay FlightStats ETA/history fallback',debugPattern:'CX_FLIGHTSTATS',debugSnippet:block.slice(0,900),url};
  }catch{return null;}
}

async function launch(){chromium.setGraphicsMode=false;return puppeteer.launch({args:[...chromium.args,'--no-sandbox','--disable-setuid-sandbox'],defaultViewport:{width:1440,height:1200,deviceScaleFactor:1},executablePath:await chromium.executablePath(),headless:'shell'});}

export async function trackFlightStatusSnapshot({flightNo='',origin='',destination='',date='',departureOnly=false}){
  const historyFlight=String(flightNo||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  const indigoHistoryFlight=/^6E0*\d{1,4}$/.test(historyFlight);
  if(!departureOnly&&indigoHistoryFlight){
    const fa=await flightAwareIndigoHistory({flightNo,date,origin,destination}).catch(()=>null);
    if(fa?.arrivalTime)return{ok:true,...fa,screenshotBase64:null,debug:{stage:'SUCCESS',targetDate:date,pattern:fa.debugPattern||'',snippet:fa.debugSnippet||''}};
  }
  if(!departureOnly&&indigoHistoryFlight){
    const fr24json=await flightRadarJsonHistory({flightNo,date,origin,destination}).catch(()=>null);
    if(fr24json?.arrivalTime)return{ok:true,...fr24json,screenshotBase64:null,debug:{stage:'SUCCESS',targetDate:date,pattern:fr24json.debugPattern||'',snippet:''}};
  }
  if(!flightNo||!date||(!departureOnly&&!origin))return{ok:false,reason:'MISSING FLIGHT STATUS INPUT'};
  const url=`https://in.trip.com/flights/status-${String(flightNo).toLowerCase()}/`;
  let browser,screenshotBase64=null,tripText='';
  try{
    browser=await launch();const page=await browser.newPage();
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/149 Safari/537.36');
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:15000});
    await new Promise(r=>setTimeout(r,2500));
    tripText=await page.evaluate(()=>document.body?.innerText||'').catch(()=> '');
    const parsed=origin?parseTripText(tripText,{flightNo,origin,destination,date}):null;
    screenshotBase64=await page.screenshot({type:'jpeg',quality:58,fullPage:false,encoding:'base64'}).catch(()=>null);
    if(parsed&&(!departureOnly||parsed.departureTime))return{ok:true,...parsed,url,screenshotBase64,debug:{stage:'SUCCESS',targetDate:date,pattern:parsed.debugPattern||'',snippet:parsed.debugSnippet||''}};
    if(!departureOnly&&indigoHistoryFlight){
      const rawFlight=String(flightNo||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
      const canonical=rawFlight.replace(/^([A-Z0-9]{2})0+(\d+)$/,'$1$2').toLowerCase();
      const frUrl=`https://free.flightradar24.com/data/flights/${canonical}`;
      try{
        await page.goto(frUrl,{waitUntil:'domcontentloaded',timeout:18000});
        const dm=String(date||'').match(/^(20\d{2})-(\d{2})-(\d{2})$/);
        const historyLabel=dm?`${Number(dm[3])} ${MONTHS[Number(dm[2])-1]} ${dm[1]}`:'';
        // FR24 fills the history rows asynchronously after the shell renders.
        // Wait for the target dated row (or at least a landed row) instead of
        // reading while the page still says "Looking".
        if(historyLabel){
          await page.waitForFunction(
            label => {
              const t=document.body?.innerText||'';
              return t.includes(label)||/\bLanded\b/i.test(t);
            },
            {timeout:9000},
            historyLabel
          ).catch(()=>null);
        }else{
          await new Promise(r=>setTimeout(r,4500));
        }
        const frText=await page.evaluate(()=>document.body?.innerText||'').catch(()=> '');
        const frParsed=parseFr24BrowserHistory(frText,{flightNo,date,origin,destination});
        console.log('fr24_browser_history_debug',rawFlight,date,'chars',frText.length,'matched',Boolean(frParsed),'dateFound',historyLabel?frText.includes(historyLabel):false,'sample',String(frText).slice(0,500),'tail',String(frText).slice(-1200));
        if(frParsed)return{ok:true,...frParsed,url:frUrl,screenshotBase64,debug:{stage:'SUCCESS',targetDate:date,pattern:frParsed.debugPattern,snippet:frParsed.debugSnippet||''}};
      }catch(e){
        console.log('fr24_browser_history_debug',rawFlight,date,'ERROR',e?.message||String(e));
      }
    }
  }catch(e){tripText=`${tripText} ${e?.message||e}`;}
  finally{try{if(browser)await browser.close()}catch{}}
  if(indigoHistoryFlight){
    const planeFinder=await planeFinderHistoricalFallback({flightNo,date,origin,destination}).catch(()=>null);
    if(planeFinder?.arrivalIsActual===true&&planeFinder?.arrivalTime)return{ok:true,...planeFinder,screenshotBase64,debug:{stage:'SUCCESS',targetDate:date,pattern:planeFinder.debugPattern,snippet:planeFinder.debugSnippet||''}};
  }
  const scheduleFallback=await flightInfoScheduleFallback({flightNo,date,destination});
  const departureFallback=await flightStatsDepartureFallback({flightNo,date,destination});
  const radarHistorical=await flightRadarScheduleFallback({flightNo,date,destination}).catch(()=>null);
  if(radarHistorical?.arrivalIsActual===true&&radarHistorical?.arrivalTime){
    return{ok:true,...radarHistorical,screenshotBase64,debug:{stage:'SUCCESS',targetDate:date,pattern:radarHistorical.debugPattern,snippet:radarHistorical.debugSnippet||''}};
  }
  if(departureFallback){
    const merged=scheduleFallback?{...departureFallback,departureOrigin:scheduleFallback.departureOrigin||departureFallback.departureOrigin||'',departureDestination:scheduleFallback.departureDestination||departureFallback.departureDestination||'',source:`${departureFallback.source} + ${scheduleFallback.source} route`}:departureFallback;
    return{ok:true,...merged,screenshotBase64,debug:{stage:'SUCCESS',targetDate:date,pattern:merged.debugPattern||departureFallback.debugPattern,snippet:merged.debugSnippet||departureFallback.debugSnippet||''}};
  }
  if(scheduleFallback)return{ok:true,...scheduleFallback,screenshotBase64,debug:{stage:'SUCCESS',targetDate:date,pattern:scheduleFallback.debugPattern,snippet:scheduleFallback.debugSnippet||''}};
  const cxFallback=await cxFlightStatsFallback({flightNo,origin,destination,date});
  if(cxFallback)return{ok:true,...cxFallback,screenshotBase64,debug:{stage:'SUCCESS',targetDate:date,pattern:cxFallback.debugPattern,snippet:cxFallback.debugSnippet||''}};
  return{ok:false,reason:'FLIGHT STATUS SOURCES HAD NO VERIFIED TARGET-DATE DATA',url,screenshotBase64,debug:{stage:'NO_TARGET_DATE',pageText:String(tripText).slice(0,5000)}};
}


export async function trackFlightArrivalEstimate({flightNo='',date='',destination=''}){
  if(!flightNo||!date)return{ok:false,reason:'MISSING FLIGHT ARRIVAL INPUT'};
  const result=await flightStatsDepartureFallback({flightNo,date,destination});
  if(result?.arrivalTime)return{ok:true,...result};
  const radar=await flightRadarScheduleFallback({flightNo,date,destination}).catch(()=>null);
  if(radar?.arrivalTime)return{ok:true,...radar};
  return{ok:false,reason:'NO VERIFIED FLIGHT ARRIVAL ETA'};
}


export async function trackFlightScheduleFast({flightNo='',date='',origin='',destination='',preferActualArrival=false}){
  if(!flightNo||!date)return{ok:false,reason:'MISSING FAST FLIGHT INPUT'};
  // Use structured flight history for manifested IndiGo shipments. Require
  // exact route and operating date; do not infer cargo receipt from landing.
  if (/^6E\s*\d/i.test(flightNo) && preferActualArrival && origin && destination) {
    const actual = await flightRadarJsonHistory({flightNo,date,origin,destination,strictIndigo:true}).catch(()=>null);
    if (actual?.arrivalIsActual === true && actual.departureIsActual === true &&
        actual.departureDate === date && actual.departureOrigin === origin &&
        actual.departureDestination === destination) return {ok:true,...actual};
  }
  // IndiGo booked cargo needs a dated schedule, never a historical landing.
  if(/^6E\s*\d/i.test(flightNo)&&!preferActualArrival&&origin&&destination){
    const candidates=await Promise.all([
      routeScheduleFallback({flightNo,date,origin,destination}).catch(()=>null),
      flightStatsDepartureFallback({flightNo,date,destination,allowBrowser:false}).catch(()=>null),
      flightInfoScheduleFallback({flightNo,date,destination}).catch(()=>null),
      flightRadarScheduleFallback({flightNo,date,destination}).catch(()=>null)
    ]);
    const valid=candidates.find(x=>x&&x.departureDate===date&&x.departureOrigin===origin&&x.departureDestination===destination&&x.departureTime&&x.scheduledArrivalTime&&x.arrivalIsActual!==true&&!/historical|landed/i.test(String(x.arrivalTimeSource||'')+' '+String(x.source||'')));
    if(!valid)return{ok:false,reason:'NO VERIFIED INDIGO DATED ROUTE SCHEDULE'};
    const arrivalDate=valid.scheduledArrivalDate||date;
    return{...valid,ok:true,arrivalDate,arrivalTime:valid.scheduledArrivalTime,arrivalTimeZone:valid.scheduledArrivalTimeZone||valid.arrivalTimeZone||'',arrivalIsActual:false,arrivalTimeSource:valid.source||'IndiGo dated route schedule'};
  }
  const schedule=await flightInfoScheduleFallback({flightNo,date,destination}).catch(()=>null);
  const stats=await flightStatsDepartureFallback({flightNo,date,destination,allowBrowser:false}).catch(()=>null);
  let radar=null,route=null;
  const base={...schedule,...stats};
  if(!base.departureTime||(!base.arrivalTime&&!base.scheduledArrivalTime)||(preferActualArrival&&stats?.arrivalIsActual!==true)){
    radar=await flightRadarScheduleFallback({flightNo,date,destination}).catch(()=>null);
  }
  const hasArrival=Boolean(stats?.arrivalTime||stats?.scheduledArrivalTime||schedule?.arrivalTime||schedule?.scheduledArrivalTime||radar?.arrivalTime||radar?.scheduledArrivalTime);
  if(!hasArrival&&origin&&destination){
    route=await routeScheduleFallback({flightNo,date,origin,destination}).catch(()=>null);
  }
  // Opt-in only: never combine an actual aircraft time with an unrelated leg.
  if(preferActualArrival){const actual=[stats,radar].find(x=>x?.arrivalIsActual===true&&x.arrivalTime&&x.departureTime&&x.departureDate===date&&x.departureOrigin===origin&&x.departureDestination===destination);if(actual)return{ok:true,...actual};}
  const result=stats||schedule||radar||route;
  if(!result)return{ok:false,reason:'NO FAST FLIGHT SCHEDULE DATA'};
  const arrivalSource=stats?.arrivalTime?stats:schedule?.arrivalTime||schedule?.scheduledArrivalTime?schedule:radar?.arrivalTime||radar?.scheduledArrivalTime?radar:route?.arrivalTime?route:null;
  const merged={...route,...radar,...schedule,...stats};
  if(arrivalSource){
    merged.arrivalDate=arrivalSource.arrivalDate||arrivalSource.scheduledArrivalDate||'';
    merged.arrivalTime=arrivalSource.arrivalTime||arrivalSource.scheduledArrivalTime||'';
    merged.arrivalIsActual=arrivalSource.arrivalIsActual===true;
    merged.arrivalTimeZone=arrivalSource.arrivalTimeZone||arrivalSource.scheduledArrivalTimeZone||'';
    merged.arrivalTimeSource=arrivalSource.arrivalTimeSource||arrivalSource.source||'Fast flight schedule';
    merged.scheduledArrivalDate=arrivalSource.scheduledArrivalDate||arrivalSource.arrivalDate||'';
    merged.scheduledArrivalTime=arrivalSource.scheduledArrivalTime||arrivalSource.arrivalTime||'';
    merged.scheduledArrivalTimeZone=arrivalSource.scheduledArrivalTimeZone||arrivalSource.arrivalTimeZone||'';
  }
  return{ok:true,...merged,source:[stats?.source,schedule?.source,radar?.source,route?.source].filter(Boolean).join(' + ')||'Fast flight schedule'};
}
