import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';
import {normalizeMawb} from './airlines.js';
import {parseKlmLiveJson,trackKlmFromOfficialLiveApi} from './klmLive.js';
import {parseKlmShipmentPageText} from './klmShipmentPage.js';
import {applyKlmProgressDetails} from './klmProgress.js';
import {localAirportTimeToIst,normalizeShipmentTimesToIst} from './exportIst.js';
import {trackAirFranceGuest} from './airFranceTrackingOne.js';

const ROOT='https://afklcargo.com/mycargo/shipment/detail/';
const digits=v=>String(v||'').replace(/\D/g,'');
const safeError=e=>String(e?.message||e).slice(0,200);
const stamp=s=>({...s,carrierCode:'AF',airlineName:'Air France Cargo',
  airFranceLiveVerifiedAt:new Date().toISOString(),klmLiveVerifiedAt:new Date().toISOString()});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
function official(url){try{return /(^|\.)afklcargo\.com$/i.test(new URL(url).hostname)}catch{return false}}
function verified(s,mawb){return s?.mawb===mawb&&Boolean(s.pieces||s.weight||(s.origin&&s.destination)||s.flightNo)}
function finish(shipment,mawb,url){
  const s=stamp({...shipment,mawb,officialTracker:url});
  for(const key of ['source','weightSource','arrivalTimeSource','departureTimeSource','bookingDateSource'])
    if(typeof s[key]==='string')s[key]=s[key].replace(/\bKLM\b/g,'AFKLM');
  // Actual final arrival requires evidence at the final station. Partial
  // station arrivals are not whole-master arrivals.
  const final=(s.klmStationEvents||[]).filter(e=>e.station===s.destination&&!e.estimated&&/ARRIVAL|ARRIVED|DELIVERED/.test(e.code));
  if(s.arrivalIsActual&&final.length&&Number(s.pieces)>0&&final.every(e=>Number(e.pieces)<Number(s.pieces))){
    s.status='PART ARRIVED';s.arrivalIsActual=false;s.arrivalEstimate=Boolean(s.scheduledArrivalDate);
    s.arrivalDate=s.scheduledArrivalDate||'';s.arrivalTime=s.scheduledArrivalTime||'';
    s.arrivalTimeSource='AFKLM final flight schedule; partial cargo arrival reported';
  }
  const via=String(s.via||'').split(/\s*\/\s*/).filter(Boolean);
  const finalLeg=(s.flightSchedule||[]).find(leg=>leg.destination===s.destination&&
    leg.flightNo===(s.finalFlightNo||s.flightNo)&&leg.departureDate===(s.finalFlightDate||s.flightDate));
  const finalStation=s.finalDepartureOrigin||finalLeg?.origin||via.at(-1)||s.origin;
  s.airFranceOfficialSchedule=Boolean(finalLeg);
  if(finalLeg?.departureTime){
    const departure=localAirportTimeToIst(finalLeg.departureDate,finalLeg.departureTime,finalLeg.origin);
    s.airFranceScheduledDepartureDate=departure?.date||finalLeg.departureDate;
    s.airFranceScheduledDepartureTime=departure?.time||finalLeg.departureTime;
    s.airFranceScheduledDepartureTimeZone=departure?.timeZone||'LOCAL';
  }
  if(s.departureIsActual===true&&s.departureOrigin&&s.departureOrigin===finalStation){
    s.finalDepartureOrigin=finalStation;
    s.finalDepartureDestination=s.destination;
    s.finalDepartureIsActual=true;
    s.finalDepartureDate||=s.departureDate;
    s.finalDepartureTime||=s.departureTime;
    s.finalDepartureTimeZone||=s.departureTimeZone;
  }
  if(s.arrivalIsActual!==true&&s.status==='DEPARTED'&&s.finalDepartureIsActual!==true)
    s.status='IN TRANSIT';
 return normalizeShipmentTimesToIst(s);
}
async function browserAttempt(mawb,url,http1,debug){
  let browser,expired=false,timer;
  const stop=()=>{try{browser?.process()?.kill('SIGKILL')}catch{}};
  const task=async()=>{
    chromium.setGraphicsMode=false;
    const executablePath=await chromium.executablePath();
    if(expired)return null;
    // Standard Chromium negotiation first. Unlike old KLM worker, do
    // not force HTTP/1.1 for every Air France request.
    browser=await puppeteer.launch({args:[...chromium.args.filter(a=>!/^--disable-http2$/.test(a)),
      ...(http1?['--disable-http2','--disable-quic']:[])],
      executablePath,headless:'shell',timeout:10000,protocolTimeout:6000});
    if(expired){stop();return null;}
    const page=await browser.newPage();
    page.setDefaultTimeout(5000);page.setDefaultNavigationTimeout(10000);
    const json=[];
    page.on('response',async r=>{
      try{
        if(!official(r.url())||!r.ok()||!/json/i.test(r.headers()['content-type']||''))return;
        const body=await r.json();
        const s=parseKlmLiveJson(body,mawb,'AFKLM current AWB-specific browser network JSON');
        if(verified(s,mawb))json.push(s);
      }catch{}
    });
    try{const res=await page.goto(url,{waitUntil:'domcontentloaded',timeout:10000});debug.http=res?.status()||0;}
    catch(e){debug.navigation=safeError(e);}
    for(let i=0;i<7&&!expired;i++){
      if(json.length)return json[0];
      let text='';
      for(const frame of page.frames().slice(0,4)){
        try{if(official(frame.url()))text+='\n'+await frame.evaluate(()=>document.body?.innerText||'')}catch{}
      }
      debug.pageUrl=page.url();debug.textLength=text.length;
      debug.awbVisible=digits(text).includes(digits(mawb));
      debug.detailsVisible=/Shipment\s+details/i.test(text);
      if(/access denied|captcha|verify you are human/i.test(text)){debug.accessRestricted=true;return null;}
      let s=parseKlmShipmentPageText(text,mawb);
      if(verified(s,mawb)){
        let station=text,list='';
        try{
          const clicked=await page.evaluate(()=>{
            const e=[...document.querySelectorAll('button,a,[role=tab]')].find(x=>/^List view$/i.test((x.innerText||'').trim()));
            if(!e)return false;e.click();return true;
          });
          if(clicked){await pause(600);list=await page.evaluate(()=>document.body?.innerText||'');}
        }catch{}
        s=applyKlmProgressDetails(s,list,station);
        const pickup=text.match(/Estimated\s+Pick\s*up\s+time\s+([A-Z]{3})\s*:\s*(\d{1,2}\s+[A-Z]{3}\s+\d{1,2}:\d{2})/i);
        if(pickup&&pickup[1]===s.destination)s.estimatedPickupText=pickup[2];
        return s;
      }
      await pause(600);
    }
    return null;
  };
  try{return await Promise.race([task(),new Promise(resolve=>{timer=setTimeout(()=>{expired=true;debug.timeout=true;stop();resolve(null)},22000)})]);}
  catch(e){debug.error=safeError(e);return null;}
  finally{clearTimeout(timer);stop();}
}
export async function trackAirFrance(input){
  const mawb=normalizeMawb(input);
  if(!mawb||!mawb.startsWith('057-'))return{ok:false,reason:'INVALID AIR FRANCE 057 MAWB'};
  const url=ROOT+digits(mawb),debug={attempts:[]};
  // API and public page are independent official access methods.
  const api=trackKlmFromOfficialLiveApi(mawb).catch(e=>({ok:false,reason:safeError(e)}));
  const first={mode:'standard-chromium',url};debug.attempts.push(first);
  const guest=trackAirFranceGuest(mawb);
  const page=browserAttempt(mawb,url,false,first);
  const direct=await Promise.race([api,pause(12000).then(()=>null)]);
  if(direct?.ok&&verified(direct.shipment,mawb)){
    // Browser attempt has its own hard deadline and never writes data.
    return{ok:true,shipment:finish(direct.shipment,mawb,url),officialTracker:url,debug:{mode:'official-api'}};
  }
  debug.api=direct?.debug||{reason:direct?.reason||'API request deadline'};
  const alternate=await guest;
  debug.trackingOne={reason:alternate.reason||'',...alternate.debug};
  if(alternate.ok&&verified(alternate.shipment,mawb))return{ok:true,shipment:finish(alternate.shipment,mawb,url),officialTracker:url,debug:{mode:'tracking-one-live',...alternate.debug}};
  let s=await page;
  if(!s&&!first.accessRestricted){
    const second={mode:'http1-chromium',url};debug.attempts.push(second);
    s=await browserAttempt(mawb,url,true,second);
  }
  if(verified(s,mawb))return{ok:true,shipment:finish(s,mawb,url),officialTracker:url,debug};
  return{ok:false,reason:'AIR FRANCE OFFICIAL LIVE AWB DETAILS UNAVAILABLE',officialTracker:url,debug};
}
