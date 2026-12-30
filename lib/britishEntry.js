import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { normalizeMawb } from './airlines.js';

const ENTRY='https://www.iagcargo.com/iagcargo/portlet/en/html/601';
const AIRLINE_URL='https://www.iagcargo.com/';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const clean=v=>String(v||'').replace(/\s+/g,' ').trim();
const pad=v=>String(v).padStart(2,'0');
const MONTH={JAN:'01',FEB:'02',MAR:'03',APR:'04',MAY:'05',JUN:'06',JUL:'07',AUG:'08',SEP:'09',OCT:'10',NOV:'11',DEC:'12'};

async function browserConfig(){
  for(const p of [process.env.CHROME_EXECUTABLE_PATH,'/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/usr/bin/google-chrome-stable'].filter(Boolean)){
    if(fs.existsSync(p))return{executablePath:p,args:['--no-sandbox','--disable-setuid-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote']};
  }
  const mod=await import('@sparticuz/chromium');
  const chromium=mod.default||mod;
  chromium.setGraphicsMode=false;
  return{executablePath:await chromium.executablePath(),args:[...chromium.args,'--no-sandbox','--disable-setuid-sandbox','--disable-dev-shm-usage']};
}
function parseDate(s=''){
  const t=String(s).toUpperCase();let m;
  m=t.match(/\b(20\d{2})[-\/.](\d{1,2})[-\/.](\d{1,2})\b/);if(m)return`${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m=t.match(/\b(\d{1,2})[-\/.](\d{1,2})[-\/.](20\d{2})\b/);if(m)return`${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  m=t.match(/\b(\d{1,2})\s+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\s+(20\d{2})\b/);if(m)return`${m[3]}-${MONTH[m[2]]}-${pad(m[1])}`;
  return'';
}
function parseTime(s=''){
  let m=String(s).match(/\b(1[0-2]|0?\d):([0-5]\d)\s*(AM|PM)\b/i);
  if(m){let h=Number(m[1])%12;if(m[3].toUpperCase()==='PM')h+=12;return`${pad(h)}:${m[2]}`;}
  m=String(s).match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);return m?`${pad(m[1])}:${m[2]}`:'';
}
function first(text,patterns=[]){for(const rx of patterns){const m=String(text||'').match(rx);if(m?.[1])return clean(m[1]);}return'';}
function allMatches(text,rx){const out=[];let m;while((m=rx.exec(String(text||'')))!==null){out.push(m);if(m.index===rx.lastIndex)rx.lastIndex++;}return out;}
export function parseBritishShipment(text='',mawb=''){
  const raw=String(text||'');
  const flat=clean(raw),upper=flat.toUpperCase();
  if(!/^125-?\d{8}$/.test(mawb)||!new RegExp('(?:^|[^0-9])125[ -]*'+mawb.slice(-8)+'(?![0-9])').test(flat)||/shipment not found/i.test(flat))return null;
  if(/AWB\s+INVALID|PLEASE\s+ENTER\s+A\s+VALID\s+AWB/i.test(flat)&&!/\bARRIVED\b|\bDEPARTED\b|\bDELIVERED\b|RECEIVED\s+ON\s+FLIGHT/i.test(flat))return null;

  let headerOrigin='',destination='';
  const routeHeader=flat.match(/SHIPMENT\s+DETAILS\s+\d{3}-?\d{8}\s+[^()]{1,80}\(([A-Z]{3})\)\s+to\s+[^()]{1,80}\(([A-Z]{3})\)/i)
    ||flat.match(/\b([A-Z]{3})\s*(?:TO|->|→|—|–)\s*([A-Z]{3})\b/i);
  if(routeHeader){headerOrigin=String(routeHeader[1]||'').toUpperCase();destination=String(routeHeader[2]||'').toUpperCase();}

  const departures=allMatches(flat,/DEPARTED\s+([A-Z][A-Z .'-]{1,60}?)\s+([A-Z]{3})\s+to\s+([A-Z][A-Z .'-]{1,60}?)\s+([A-Z]{3})\s+(\d{2}\/\d{2}\/\d{4})(?:\s+(\d{2}:\d{2}))?(?:\s+Flight\s+(BA\s*\d{2,4}))?/gi);
  let origin=headerOrigin;
  if(!origin&&departures.length)origin=String(departures[departures.length-1][2]||'').toUpperCase();
  const via=[...new Set(departures.flatMap(m=>[m[2],m[4]]).map(v=>String(v||'').toUpperCase()).filter(v=>v&&v!==origin&&v!==destination))].reverse().join(' / ');
  const firstLeg=departures.find(m=>String(m[2]).toUpperCase()===origin);
  const finalLeg=destination?departures.find(m=>String(m[4]).toUpperCase()===destination):null;

  // IAG's current result page can show pieces as "25 Package/s 0.00 Total"
  // without a kg unit. Keep the package count, but never treat an unlabelled
  // "0.00 Total" as cargo weight.
  const totalWithKg=flat.match(/\b(\d{1,6})\s+Package\/s\s+([\d,.]+)\s*(?:kg|kgs)\b(?:\s+Total\b)?/i)
    ||flat.match(/\b(\d{1,6})\s+(?:PCS|PIECES?|PACKAGES?)\s*[-–]?\s*([\d,.]+)\s*(?:kg|kgs)\b/i);
  const packageOnly=flat.match(/\b(\d{1,6})\s+(?:Package\/s|Packages?|Piece\/s|Pieces?|PCS)\b/i);
  const pieces=totalWithKg?String(totalWithKg[1]||''):(packageOnly?String(packageOnly[1]||''):first(flat,[/\b(?:PIECES?|PCS|PACKAGES?)\b\s*[:\-]?\s*(\d{1,6})/i]));
  const rawWeight=totalWithKg?String(totalWithKg[2]||'').replace(/,/g,''):first(flat,[/\b(?:GROSS\s*WEIGHT|WEIGHT)\b\s*[:\-]?\s*([\d,.]+)\s*(?:KG|KGS)\b/i]).replace(/,/g,'');

  const weight=Number(rawWeight)>0?rawWeight:'';
  const arrivals=allMatches(flat,/ARRIVED\s+([A-Z][A-Z .'-]{1,60}?)\s+([A-Z]{3})\s+(\d{2}\/\d{2}\/\d{4})\s+(\d{2}:\d{2})(?:\s+Flight\s+(BA\s*\d{2,4}))?/gi);
  const delivered=allMatches(flat,/DELIVERED\s+([A-Z][A-Z .'-]{1,60}?)\s+([A-Z]{3})\s+(\d{2}\/\d{2}\/\d{4})\s+(\d{2}:\d{2})/gi);
  const received=allMatches(flat,/RECEIVED\s+ON\s+FLIGHT\s+([A-Z][A-Z .'-]{1,60}?)\s+([A-Z]{3})\s+(\d{2}\/\d{2}\/\d{4})\s+(\d{2}:\d{2})(?:\s+Flight\s+(BA\s*\d{2,4}))?/gi);

  // For connecting shipments, an intermediate ARRIVED/RECEIVED milestone must not be
  // treated as final-destination arrival. Only accept those milestones when their
  // station matches the shipment destination; fall back to the first event only
  // when the destination itself is unknown.
  const finalArrival=destination?(arrivals.find(m=>String(m[2]).toUpperCase()===destination)||null):null;
  const finalDelivered=destination?(delivered.find(m=>String(m[2]).toUpperCase()===destination)||null):null;
  const finalReceived=destination?(received.find(m=>String(m[2]).toUpperCase()===destination)||null):null;

  let arrivalDate='',arrivalTime='',arrivalIsActual=false,arrivalSource='';
  if(finalArrival){arrivalDate=parseDate(finalArrival[3]);arrivalTime=parseTime(finalArrival[4]);arrivalIsActual=true;arrivalSource='ARRIVED at destination';}
  else if(finalReceived){arrivalDate=parseDate(finalReceived[3]);arrivalTime=parseTime(finalReceived[4]);arrivalIsActual=true;arrivalSource='RECEIVED ON FLIGHT at destination';}
  else{
    const eta=flat.match(/\b(?:ETA|STA|EXPECTED ARRIVAL|SCHEDULED ARRIVAL)\b\s*[:\-]?\s*(?:[A-Z .'-]+?\s+)?([A-Z]{3})\s+(\d{2}\/\d{2}\/20\d{2})\s+(\d{2}:\d{2})/i);
    if(destination&&eta?.[1]?.toUpperCase()===destination){arrivalDate=parseDate(eta[2]);arrivalTime=parseTime(eta[3]);arrivalSource='ETA/STA';}
  }

  let flightNo='';
  if(finalArrival?.[5])flightNo=String(finalArrival[5]).replace(/[\s-]+/g,'').toUpperCase();
  else if(finalReceived?.[5])flightNo=String(finalReceived[5]).replace(/[\s-]+/g,'').toUpperCase();
  else if(destination&&departures.length){const d=departures.find(m=>String(m[4]).toUpperCase()===destination&&m[7]);if(d)flightNo=String(d[7]).replace(/[\s-]+/g,'').toUpperCase();}
  if(!flightNo)flightNo=first(upper,[/\b(BA\s*[- ]?\d{2,4})\b/]).replace(/[\s-]+/g,'');

  const bookingDate=parseDate(first(flat,[
    /\b(?:BOOKED|BOOKING DATE)\s*[:\-]?\s*(\d{2}\/\d{2}\/20\d{2})/i,
    /(\d{2}\/\d{2}\/20\d{2})\s+(?:\d{2}:\d{2}\s+)?BOOKED\b/i
  ]));

  // Export departure must come from the first-leg DEPARTED milestone timestamp,
  // not from the later operational date printed inside the route line.
  let departureDate='',departureTime='';
  if(origin){
    // IAG renders the event date once as a section heading. For older/completed
    // shipments the DEPARTED row may contain only its event time (e.g. 05:34),
    // so recover the nearest preceding DD/MM/YYYY heading instead of requiring
    // date + time immediately before DEPARTED.
    const depEventRx=new RegExp('(\\d{2}:\\d{2})\\s+DEPARTED\\s+[A-Z][A-Z .\\\'-]{1,60}?\\s+'+origin+'\\s+to\\s+','i');
    const dm=depEventRx.exec(flat);
    if(dm){
      departureTime=parseTime(dm[1]);
      const before=flat.slice(0,dm.index);
      const dates=[...before.matchAll(/\b(\d{2}\/\d{2}\/20\d{2})\b/g)];
      if(dates.length)departureDate=parseDate(dates[dates.length-1][1]);
    }
  }

  let status=/\bBOOKED\b/i.test(flat)?'BOOKED':'TRACKING';
  if(finalDelivered)status='DELIVERED';
  else if(finalArrival||finalReceived)status='ARRIVED';
  else if(/\bOFFLOAD(?:ED)?\b|\bDELAY(?:ED)?\b|SHORT\s*SHIP/i.test(flat))status='DELAYED';
  else if(finalLeg)status='DEPARTED';
  else if(departures.length||/\bDEPARTED\b|IN\s+TRANSIT|AIRBORNE|IN\s+FLIGHT/i.test(flat))status='IN TRANSIT';

  const deliveredDate=finalDelivered?parseDate(finalDelivered[3]):'';
  const deliveredTime=finalDelivered?parseTime(finalDelivered[4]):'';
  const useful=Boolean((origin&&destination)||pieces||weight||flightNo||bookingDate||arrivalDate||arrivalTime||deliveredDate||departures.length||arrivals.length);
  const baLeg=finalLeg?.[7]?{origin:finalLeg[2].toUpperCase(),destination,
    date:parseDate(finalLeg[5]),flightNo:finalLeg[7].replace(/\s/g,'').toUpperCase()}:undefined;
  return useful?{baLeg,mawb,carrierCode:'BA',airlineName:'British Airways / IAG Cargo',officialTracker:AIRLINE_URL,origin,destination,via,bags:pieces,pieces,weight,flightNo,departureFlightNo:String(firstLeg?.[7]||'').replace(/\s+/g,'').toUpperCase(),departureOrigin:origin,departureDestination:String(firstLeg?.[4]||'').toUpperCase(),finalFlightNo:finalLeg||finalArrival||finalReceived?flightNo:'',finalFlightOrigin:String(finalLeg?.[2]||'').toUpperCase(),finalFlightDestination:destination,finalDepartureIsActual:Boolean(finalLeg),bookingDate,departureDate,departureTime,departureIsActual:Boolean(firstLeg&&departureDate&&departureTime),arrivalDate,arrivalTime,arrivalIsActual,arrivalEstimate:Boolean(!arrivalIsActual&&arrivalDate&&arrivalTime),status,arrivalSource,deliveredDate,deliveredTime,source:'IAG Cargo official Track & Trace'}:null;
}
async function pageText(page){let out='';for(const f of page.frames()){try{out+='\n'+await f.evaluate(()=>document.body?.innerText||'');}catch{}}return out;}
async function acceptCookies(page){for(const f of page.frames()){try{await f.evaluate(()=>{const vis=e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();return s.display!=='none'&&s.visibility!=='hidden'&&r.width>20&&r.height>10};const b=[...document.querySelectorAll('button,[role="button"],a')].filter(vis).find(x=>/accept all|accept cookies|allow all|agree/i.test((x.innerText||x.textContent||'').trim()));b?.click();});}catch{}}}
async function inspectInputs(page){const rows=[];for(const f of page.frames()){try{const a=await f.evaluate(()=>[...document.querySelectorAll('input')].map((e,i)=>({i,id:e.id,name:e.name,type:e.type,placeholder:e.placeholder,value:e.value,aria:e.getAttribute('aria-label')||'',visible:!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)})));rows.push({frame:f.url(),inputs:a});}catch{}}return rows;}
async function realType(el,value){await el.click({clickCount:3}).catch(()=>{});await el.press('Control+A').catch(()=>{});await el.press('Backspace').catch(()=>{});await el.type(value,{delay:85});await el.press('Tab').catch(()=>{});}
async function fillReal(page,mawb){
  const prefix=mawb.slice(0,3),serial=mawb.slice(4);
  for(const f of page.frames()){
    try{
      let one=await f.$('#search-by-awb');
      if(!one){
        const handles=await f.$$('input');
        for(const h of handles){
          const meta=await h.evaluate(e=>({type:(e.type||'text').toLowerCase(),desc:`${e.id||''} ${e.name||''} ${e.placeholder||''} ${e.getAttribute('aria-label')||''}`,visible:!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)}));
          if(!meta.visible||['hidden','checkbox','radio','submit','button'].includes(meta.type))continue;
          if(/XXX-YYYYYYYY|AWB|AIR\s*WAYBILL|AIRWAY|SHIPMENT|TRACKING/i.test(meta.desc)){one=h;break;}
        }
      }
      let mode='';
      let n=null;
      if(one){await realType(one,mawb);mode='single-visible';}
      else{
        let p=await f.$('#awb_cia');if(!p)p=await f.$('input[name="awb_cia"]');if(!p)p=await f.$('input[name="awb.cia"]');
        n=await f.$('#awb_cod');if(!n)n=await f.$('input[name="awb_cod"]');if(!n)n=await f.$('input[name="awb.cod"]');
        if(!(p&&n))continue;
        await p.evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));},prefix);
        await n.evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));},serial);
        mode='split-hidden-fallback';
      }
      await sleep(500);
      const clicked=await f.evaluate(()=>{const submit=document.querySelector('#new-search-form-button');if(submit&&!submit.disabled){submit.click();return 'Search'}const vis=e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();return s.display!=='none'&&s.visibility!=='hidden'&&r.width>20&&r.height>10&&!e.disabled};const label=e=>(e.innerText||e.value||e.textContent||e.getAttribute('aria-label')||'').replace(/\s+/g,' ').trim();const b=[...document.querySelectorAll('button,input[type="submit"],input[type="button"],a,[role="button"]')].filter(vis).find(e=>/^SEARCH$/i.test(label(e))||/^TRACK(?:\s+SHIPMENT)?$/i.test(label(e))||/TRACK\s+YOUR\s+SHIPMENT/i.test(label(e)));if(!b)return'';b.click();return label(b);}).catch(()=> '');
      if(clicked)return{filled:true,clicked,mode,frame:f.url(),value:mawb};
      if(one)await one.press('Enter').catch(()=>{});else if(n)await n.press('Enter').catch(()=>{});
      return{filled:true,clicked:'Enter',mode,frame:f.url(),value:mawb};
    }catch{}
  }
  return{filled:false,mode:'no-input'};
}
export function iagNotFound(mawb){
  const mismatch=Number(mawb.slice(4,11))%7!==Number(mawb.at(-1));
  return {ok:false,notFound:true,reason:'IAG CARGO SHIPMENT NOT FOUND: '+mawb+
    (mismatch?' - CHECK DIGIT MISMATCH, VERIFY ORIGINAL WAYBILL':''),officialTracker:ENTRY};
}
function visibleText(html){
  return clean(html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' ')
    .replace(/<[^>]*>|&nbsp;|&#160;/gi,' ').replace(/&#47;/g,'/'));
}

// IAG publishes one date heading per day. Operational dates inside the
// event description must never become the next event's heading.
export function parseIagPage(html,mawb){
  const text=visibleText(html);
  if(text.includes(mawb)&&/shipment not found/i.test(text))return iagNotFound(mawb);
  const id=text.match(/shipment details\s+(125[- ]?\d{8})\b/i)?.[1];
  if(!id||normalizeMawb(id)!==mawb)return null;
  const shipment=parseBritishShipment(text,mawb);
  if(!shipment)return null;
  const events=[];
  let day='';
  for(const row of html.split(/<div\b[^>]*class=["'][^"']*\btimelineright\b[^"']*["'][^>]*>/i).slice(1)){
    const heading=row.match(/class=["']timelinedate hidden-xs["'][^>]*>([^<]+)/i);
    if(heading)day=parseDate(heading[1]);
    const hour=parseTime(row.match(/class=["']timelinehour["'][^>]*>([^<]+)/i)?.[1]);
    const kind=clean(row.match(/<h3\b[^>]*>([^<]+)/i)?.[1]).toUpperCase();
    const info=[...row.matchAll(/<span\b[^>]*class=["']timelineinfo["'][^>]*>([^<]*)/gi)].map(m=>clean(m[1]));
    const route=info[0]?.split(/\s+to\s+/i)||[];
    const station=s=>s?.toUpperCase().match(/\b[A-Z]{3}$/)?.[0];
    const flightNo=info.join(' ').match(/\bFlight\s+([A-Z]{2}\s*\d{2,4})\b/i)?.[1].replace(/\s/g,'').toUpperCase();
    const pieces=info.join(' ').match(/(\d+)\s+Package\/s/i)?.[1];
    events.push({kind,day,hour,from:station(route[0]),to:station(route[1]),flightNo,pieces,
      date:parseDate(info[1]),time:parseTime(info[1]+' '+(info[2]||''))});
  }
  const booked=events.find(e=>e.kind==='BOOKED'&&e.day);
  if(booked)shipment.bookingDate=booked.day;
  const dep=events.find(e=>e.kind==='DEPARTED'&&e.from===shipment.origin);
  if(dep?.day&&dep.hour)Object.assign(shipment,{departureDate:dep.day,departureTime:dep.hour,departureIsActual:true});
  const manifest=events.find(e=>e.kind==='MANIFESTED');
  if(manifest){
    shipment.manifested=true;
    shipment.flightNo||=manifest.flightNo||'';
    if(['BOOKED','TRACKING'].includes(shipment.status))shipment.status='MANIFESTED';
  }
  const final=e=>shipment.destination&&(e.to||e.from)===shipment.destination;
  const eta=events.find(e=>final(e)&&/^(EXPECTED ARRIVAL|SCHEDULED ARRIVAL|ETA|STA)$/.test(e.kind)&&e.date&&e.time);
  if(eta){
    Object.assign(shipment,{scheduledArrivalDate:eta.date,scheduledArrivalTime:eta.time});
    if(!shipment.arrivalIsActual)Object.assign(shipment,{arrivalDate:eta.date,arrivalTime:eta.time,arrivalEstimate:true,arrivalSource:'ETA/STA'});
  }
  // Repeated ARR and RCF scans often describe the same flight. Only split
  // when distinct final flights carry less than the whole consignment.
  const parts=new Map();
  for(const e of events){
    if(!final(e)||e.kind!=='ARRIVED'||!e.flightNo||!e.date||!e.time||!(+e.pieces>0&&+e.pieces<+shipment.pieces))continue;
    const partId=e.flightNo.replace(/^([A-Z]{2})0+/,'$1')+'-'+e.date;
    if(!parts.has(partId))parts.set(partId,{partId,flightNo:e.flightNo,pieces:e.pieces,bags:e.pieces,
      destination:shipment.destination,arrivalStation:shipment.destination,arrivalDate:e.date,
      arrivalTime:e.time,arrivalIsActual:true,status:'ARRIVED'});
  }
  // Match the service date printed beside the flight, before any IST conversion.
  const legs=new Map();
  for(const e of events){
    if(e.kind!=='DEPARTED'||!e.to||!final(e)||!e.from||!e.flightNo||!(e.date||e.day))continue;
    const flightNo=e.flightNo.replace(/^([A-Z]{2})0+/,'$1');
    const date=e.date||e.day;
    const key=flightNo+'-'+date;
    if(!legs.has(key))legs.set(key,{flightNo,origin:e.from,destination:e.to,date,pieces:e.pieces});
  }
  if(legs.size===1)shipment.baLeg=[...legs.values()][0];
  const arrived=[...parts.values()];
  const count=arrived.reduce((n,p)=>n+Number(p.pieces),0);
  // Pair overnight arrivals with a single matching departure. Ambiguous
  // repeated flight numbers must not create extra bags.
  const flying=[...legs.entries()].filter(([,leg])=>+leg.pieces>0&&+leg.pieces<+shipment.pieces&&
    !arrived.some(p=>p.flightNo.replace(/^([A-Z]{2})0+/,'$1')===leg.flightNo));
  const total=count+flying.reduce((sum,[,leg])=>sum+Number(leg.pieces),0);
  let accounted=count;
  if(total<=Number(shipment.pieces)&&!shipment.deliveredDate&&(!shipment.arrivalIsActual||count)){
    for(const [partId,leg] of flying){
      arrived.push({partId,flightNo:leg.flightNo,flightDate:leg.date,baLeg:leg,pieces:leg.pieces,
        bags:leg.pieces,destination:leg.destination,status:'DEPARTED',arrivalIsActual:false});
    }
    accounted=total;
  }
  if(accounted){
    if(count>Number(shipment.pieces))return {ok:false,reason:'IAG CONFLICTING PART TOTALS',officialTracker:ENTRY};
    Object.assign(shipment,{masterPieces:shipment.pieces,partLoad:true,isPartLoad:true,partShipments:arrived});
    if(accounted<Number(shipment.pieces)){
      const remaining=String(Number(shipment.pieces)-accounted);
      arrived.push({partId:'IAG-PENDING',pieces:remaining,bags:remaining,arrivalIsActual:false,
        status:'PENDING',destination:shipment.destination});
    }
    if(count<Number(shipment.pieces)){
      Object.assign(shipment,{status:accounted>count?'DEPARTED':'IN TRANSIT',arrivalIsActual:false,arrivalEstimate:false,
      arrivalDate:'',arrivalTime:'',arrivalSource:'',deliveredDate:'',deliveredTime:''});
    }
  }
  return {ok:true,shipment,officialTracker:ENTRY,debug:{stage:'IAG_FORM_RESULT'}};
}

export async function requestIag(mawb,send=fetch){
  for(let attempt=0;attempt<2;attempt++){
    try{
      const response=await send(ENTRY+'/main/search',{
        method:'POST',headers:{accept:'text/html',referer:ENTRY},
        body:new URLSearchParams({userToken:'','awb.cia':'125','awb.cod':mawb.slice(-8)}),
        cache:'no-store',signal:AbortSignal.timeout(10000)
      });
      if(response.ok)return parseIagPage(await response.text(),mawb);
      await response.body?.cancel();
      if(response.status===429||response.headers.get('retry-after'))
        return {ok:false,reason:'IAG TEMPORARILY UNAVAILABLE HTTP '+response.status,officialTracker:ENTRY};
      if(response.status<500&&response.status!==408)return null;
    }catch(error){
      if(attempt)return {ok:false,reason:'IAG REQUEST FAILED: '+error.name,officialTracker:ENTRY};
    }
    if(!attempt)await sleep(500);
  }
  return {ok:false,reason:'IAG TEMPORARILY UNAVAILABLE',officialTracker:ENTRY};
}

export async function trackBritishEntry(input){
  const mawb=normalizeMawb(input);if(!mawb||!mawb.startsWith('125-'))return{ok:false,reason:'INVALID BRITISH AIRWAYS MAWB'};
  let browser;
  try{
    // Use the official search form action. A navigation or an echoed input
    // alone is not shipment evidence. Retain browser support for dynamic pages.
    const result=await requestIag(mawb);
    if(result)return result;
    const cfg=await browserConfig();browser=await puppeteer.launch({headless:'shell',executablePath:cfg.executablePath,args:cfg.args,defaultViewport:{width:1440,height:1100,deviceScaleFactor:1}});
    const page=await browser.newPage();await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36');await page.setExtraHTTPHeaders({'Accept-Language':'en-GB,en;q=0.9'});await page.evaluateOnNewDocument(()=>{try{Object.defineProperty(navigator,'webdriver',{get:()=>undefined});}catch{}});
    await page.goto(ENTRY,{waitUntil:'domcontentloaded',timeout:30000});await sleep(2600);await acceptCookies(page);await sleep(500);
    const before=await pageText(page),inputs=await inspectInputs(page);if(/captcha|verify you are human|security check|cloudflare|turnstile|access denied/i.test(before))return{ok:false,reason:'IAG CARGO SECURITY/CAPTCHA REQUIRES MANUAL CHECK',officialTracker:AIRLINE_URL,debug:{stage:'CAPTCHA'}};
    const setup=await fillReal(page,mawb);if(!setup.filled)return{ok:false,reason:'IAG CARGO TRACK INPUT WAS NOT FOUND ON ENTRY PAGE',officialTracker:AIRLINE_URL,debug:{stage:'NO_INPUT',inputs,pageText:before.slice(0,6000)}};
    await page.waitForFunction(()=>/shipment details|shipment not found|package\/s|AWB invalid/i.test(document.body.innerText),{timeout:15000}).catch(()=>{});
    const visible=await pageText(page);
    if(visible.includes(mawb)&&/shipment not found/i.test(visible))return iagNotFound(mawb);
    const parsed=parseIagPage(await page.content(),mawb);if(parsed)return parsed;
    const shipment=parseBritishShipment(visible,mawb);const screenshotBase64=await page.screenshot({type:'jpeg',quality:68,fullPage:false,encoding:'base64'}).catch(()=>null);
    if(shipment)return{ok:true,shipment,screenshotBase64,officialTracker:AIRLINE_URL,debug:{stage:'SUCCESS',url:page.url(),setup,inputs,pageText:visible.slice(0,9000)}};
    const invalid=/AWB\s+INVALID|PLEASE\s+ENTER\s+A\s+VALID\s+AWB/i.test(visible);
    return{ok:false,reason:invalid?'IAG CARGO FORM DID NOT ACCEPT THE AUTOMATED ENTRY':'IAG CARGO RETURNED NO VERIFIED SHIPMENT FIELDS',officialTracker:AIRLINE_URL,screenshotBase64,automationRejected:invalid,debug:{stage:invalid?'FORM_REJECTED':'NO_FIELDS',url:page.url(),setup,inputs,pageText:visible.slice(0,9000)}};
  }catch(e){return{ok:false,reason:`BA ENTRY TRACKING ERROR: ${e?.message||e}`,officialTracker:AIRLINE_URL,debug:{stage:'ERROR'}};}finally{try{if(browser)await browser.close()}catch{}}
}
