import {partIdentity} from './partMail.js';

// Use the same eligibility and movement identity in the view and on each save retry.
export function emiratesGroup(row){
    if(!String(row.mawb||'').replace(/\D/g,'').startsWith('176')||row.customsCleared===true)return null;
    const parts=Array.isArray(row.partShipments)?row.partShipments.filter(Boolean):[];
    if(parts.length!==row.partShipments?.length||parts.length<2||parts.some(p=>p.customsCleared===true)||parts.some(p=>Boolean(p.mailSent)!==Boolean(parts[0].mailSent)))return null;
    const flight=v=>String(v||'').trim().toUpperCase().replace(/^EK0+/,'EK');

    const keys=parts.map(p=>{
      const f=flight(p.flightNo);
      if(!f)return '';
      const actual=p.arrivalIsActual===true;
      const date=p.arrivalDate||(!actual?row.arrivalDate:'');
      const time=p.arrivalTime||(!actual?row.arrivalTime:'');
      return date&&time?JSON.stringify([f,date,time,actual]):'';
    });
    if(!keys[0]||keys.some(k=>k!==keys[0]))return null;
    const total=Number(row.totalPieces||parts[0].totalPieces||0);
    const kg=Number(row.totalWeight||parts[0].totalWeight||0);
    const sum=parts.reduce((n,p)=>n+Number(p.pieces||0),0);
    const weight=parts.reduce((n,p)=>n+Number(p.weight||0),0);
    if(!total||!kg||sum!==total||Math.abs(weight-kg)>.01)return null;
    const [,date,time,actual]=JSON.parse(keys[0]);
    // Arrived ABS parts need independent customs controls even on the same flight.
    if(actual&&String(row.clientName||row.client||'').trim().toUpperCase()==='ABS'&&
       (row.isPartLoad===true||row.partLoad===true))return null;
    const ids=parts.map(partIdentity).sort();
    if(new Set(ids).size!==parts.length||!Number.isFinite(weight)||!Number.isFinite(kg))return null;
    const group=JSON.stringify([keys[0],total,kg,ids]);
    return {...row,_emiratesMailGroup:group,flightNo:parts[0].flightNo,mailSent:parts[0].mailSent===true,partLoad:false,isPartLoad:false,partShipments:[],pieces:String(total),bags:String(total),weight:String(kg),arrivalDate:date,arrivalTime:time,arrivalIsActual:actual,arrivalEstimate:!actual,status:actual?'ARRIVED':'PLANNED',remarks:actual?'Complete load arrived':'Complete load planned — subject to live refresh'};
}

export function setEmiratesMail(row,group,sent,at){
  if(!group||typeof sent!=='boolean'||emiratesGroup(row)?._emiratesMailGroup!==group)return null;
  const fields={mailSent:sent,mailUpdatedAt:at};
  return {...row,...fields,partShipments:row.partShipments.map(part=>({...part,...fields}))};
}

// Keep combined Mail controls until Mail YES. Customs decisions then need
// individual physical IDs even when every bag arrived on the same flight.
export function emiratesActiveRow(row){
  const group=emiratesGroup(row);
  if(!group)return row;
  return group.arrivalIsActual && group.mailSent ? row : group;
}
