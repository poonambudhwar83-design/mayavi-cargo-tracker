import {normalizeMawb} from './airlines.js';
const API='https://tracking.one/api/guest/v1/shipments/air';
const digits=v=>String(v??'').replace(/\D/g,'');
export function positiveBritishKg(value){
 if(value&&typeof value==='object')value=value.value??value.amount;
 const s=String(value??'').trim().replace(/,/g,'');
 return /^\d+(?:\.\d+)?(?:\s*kg)?$/i.test(s)&&Number.parseFloat(s)>0?String(Number.parseFloat(s)):'';
}
export function parseBritishWeight(obj,mawb){
 const id=digits(mawb);if(!/^125\d{8}$/.test(id)||obj?.success===false||/NO_RESPONSE|NOT_FOUND|INVALID/i.test(String(obj?.statusCode||'')))return null;
 const s=obj?.shipment;if(!s||typeof s!=='object')return null;
 const keys=['number','awb','awbNumber','airWaybill','airWaybillNumber','mawb','trackingNumber','shipmentNumber','reference'];
 if(![s,obj].some(x=>keys.some(k=>digits(x?.[k])===id)))return null;
 const c=s.cargo||{};
 const unit=String(c.weightUnit||c.weight?.unit||'').toUpperCase();
 const weight=positiveBritishKg(c.grossWeightKg)||positiveBritishKg(c.weightKg)||(/^(KG|KGS|KILOGRAMS?)$/.test(unit)?positiveBritishKg(c.weight):'');
 if(!weight)return null;
 return {mawb:normalizeMawb(mawb),weight,weightSource:'Tracking One AWB-matched cargo weight (BA)',baWeightVerifiedAt:new Date().toISOString()};
}
export async function trackBritishWeight(input){
 const mawb=normalizeMawb(input);if(!mawb?.startsWith('125-'))return{ok:false,reason:'INVALID BA AWB'};
 try{
 const r=await fetch(API+'?number='+encodeURIComponent(mawb)+'&routePath=true',{headers:{accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(15000)});
 if(!r.ok)return{ok:false,reason:'Tracking One HTTP '+r.status};
 const obj=await r.json(),weight=parseBritishWeight(obj,mawb);
 return weight?{ok:true,...weight}:{ok:false,reason:'No AWB-matched positive cargo weight'};
 }catch(e){return{ok:false,reason:String(e?.message||e).slice(0,160)}}
}
