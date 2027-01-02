import {partIdentity} from './partMail.js';

const flight=v=>String(v||'').toUpperCase().replace(/[\s-]/g,'').replace(/^EK0+(?=\d)/,'EK');
const clock=v=>String(v||'').trim().replace(/^(\d):/,'0$1:').replace(/^(\d\d:\d\d):00$/,'$1');

// Only confirmed destination receipts with matching totals can become a
// complete arrival. Planned groups remain a Mail-only convenience.
function movement(row){
  if(!String(row.mawb||'').replace(/\D/g,'').startsWith('176') ||
     (row.shipmentType && row.shipmentType!=='IMPORT'))return null;
  const parts=row.partShipments;
  if(!Array.isArray(parts)||parts.length<2||parts.some(p=>!p||!(Number(p.pieces)>0)||!(Number(p.weight)>0)))return null;
  const actual=parts.every(p=>p.arrivalIsActual===true);
  if(!actual&&parts.some(p=>p.arrivalIsActual===true))return null;
  const keys=parts.map(p=>{
    const f=flight(p.flightNo);
    const date=String(p.arrivalDate||(!actual&&row.arrivalDate)||'').trim();
    const time=clock(p.arrivalTime||(!actual&&row.arrivalTime));
    return f&&date&&time?JSON.stringify([f,date,time,actual]):'';
  });
  if(!keys[0]||keys.some(k=>k!==keys[0]))return null;
  const total=Number(row.totalPieces||row.masterPieces||parts[0].totalPieces||row.bags);
  const kg=Number(row.totalWeight||row.masterWeight||parts[0].totalWeight||row.weight);
  const weight=parts.reduce((n,p)=>n+Number(p.weight),0);
  if(parts.reduce((n,p)=>n+Number(p.pieces),0)!==total||!Number.isFinite(weight)||
     !Number.isFinite(kg)||Math.abs(weight-kg)>.001)return null;
  const ids=parts.map(partIdentity).sort();
  if(new Set(ids).size!==parts.length)return null;
  const [,date,time]=JSON.parse(keys[0]);
  const mixed=parts.some(p=>!!p.mailSent!==!!parts[0].mailSent);
  const mailState=mixed?parts.map((p,i)=>p.mailSent?partIdentity(p,i):null).filter(Boolean).sort():null;
  return {group:JSON.stringify([keys[0],total,kg,ids,mailState]),total,kg,date,time,actual};
}

export function emiratesGroup(row){
  const move=movement(row);
  if(!move)return null;
  const parts=row.partShipments;
  const {group,total,kg,date,time,actual}=move;
  if(!actual&&(row.customsCleared||parts.some(p=>p.customsCleared||Boolean(p.mailSent)!==Boolean(parts[0].mailSent))))return null;
  const cleared=row.customsCleared===true||parts.every(p=>p.customsCleared===true);
  const latest=parts.reduce((a,b)=>String(a.customsClearedAt||'')>String(b.customsClearedAt||'')?a:b);
  const mailKey=parts.some(p=>p.customsCleared===true)?group+'|cleared':group;
  return {...row,_emiratesMailGroup:mailKey,_emiratesCustomsGroup:group,flightNo:parts[0].flightNo,mailSent:parts.every(p=>p.mailSent===true),
    customsCleared:cleared,customsClearedAt:cleared?(row.customsClearedAt||latest.customsClearedAt||''):'',
    customsClearedBy:cleared?(row.customsClearedBy||latest.customsClearedBy||''):'',
    partLoad:false,isPartLoad:false,partShipments:[],pieces:String(total),bags:String(total),weight:String(kg),
    arrivalDate:date,arrivalTime:time,arrivalIsActual:actual,arrivalEstimate:!actual,
    status:actual?'ARRIVED':'PLANNED',remarks:actual?'Complete load arrived':'Complete load planned — subject to live refresh'};
}

export function emiratesArrival(row){
  const grouped=emiratesGroup(row);
  return grouped?.arrivalIsActual?grouped:null;
}

export function setEmiratesMail(row,group,sent,at){
  const view=emiratesGroup(row);
  if(!group||typeof sent!=='boolean'||view?._emiratesMailGroup!==group||view.customsCleared||
     (!sent&&row.partShipments.some(p=>p.customsCleared===true)))return null;
  const fields={mailSent:sent,mailUpdatedAt:at};
  return {...row,...fields,partShipments:row.partShipments.map(part=>({...part,...fields}))};
}

export function setEmiratesCustoms(row,group,clear,at,actor){
  const view=emiratesArrival(row);
  if(!view||view._emiratesCustomsGroup!==group||typeof clear!=='boolean')return null;
  if(view.customsCleared===clear)return row;
  if(clear&&!view.mailSent)return null;
  const fields={customsCleared:clear,customsClearedAt:clear?at:'',customsClearedBy:clear?actor:''};
  return {...row,...fields,partLoad:false,isPartLoad:false,mailSent:view.mailSent,partShipments:row.partShipments.map(p=>
    clear&&p.customsCleared===true?p:{...p,...fields})};
}

// Tracking may rebuild receipt arrays. Derive the master from saved decisions,
// never from the airline's arrival status or an older whole-load flag.
export function ekReceiptState(row){
  const view=emiratesArrival({...row,customsCleared:false,customsClearedAt:'',customsClearedBy:''});
  return {customsCleared:view?.customsCleared===true,customsClearedAt:view?.customsClearedAt||'',
    customsClearedBy:view?.customsClearedBy||'',...(view?{partLoad:false,isPartLoad:false,mailSent:view.mailSent}:{})};
}

export function ekFinancials(data,awb,financial,parts){
  if(!emiratesArrival({...data,mawb:awb}))return financial;
  const keys=new Set(data.partShipments.map((p,i)=>awb+'::'+partIdentity(p,i)));
  const matching=parts.filter(p=>keys.has(p.part_key));
  const result={...financial};
  for(const field of ['total_duty','excess_weight']){
    const values=matching.map(p=>p[field]).filter(v=>v!=null&&v!=='');
    if(result[field]==null&&values.length)result[field]=values.reduce((n,v)=>n+Number(v),0);
  }
  return result;
}

export function differentEkArrivals(row){
  if(!String(row.mawb||'').replace(/\D/g,'').startsWith('176')||!Array.isArray(row.partShipments))return false;
  const actual=row.partShipments.filter(p=>p?.arrivalIsActual===true&&p.flightNo&&p.arrivalDate&&p.arrivalTime);
  return new Set(actual.map(p=>[flight(p.flightNo),p.arrivalDate,clock(p.arrivalTime)].join('|'))).size>1;
}
