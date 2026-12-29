import { localAirportTimeToIst } from './exportIst.js';
import { importIstMoment, importMailSixHoursBefore } from './importEtaTimeline.js';
import { mergePartMail, mergePartCustoms } from './partMail.js';

const kg=q=>['K','KG','KGS'].includes(q?.weight?.unit?.code)&&Number(q.weight.value)>0
  ?String(q.weight.value):'';

function eventTime(itinerary,event,destination){
  const utc=itinerary.arrivalDateTimeUTC?.actual;
  const local=itinerary.arrivalDateTimeLocal?.actual||event.statusDate?.achieved;
  const stamp=utc||local||'';
  const match=/^(20\d\d-\d\d-\d\d)[ T](\d\d:\d\d)/.exec(stamp);
  if(!match||importIstMoment(match[1],match[2])===null)return null;
  if(!utc)return localAirportTimeToIst(match[1],match[2],destination);
  const ist=new Date(importIstMoment(match[1],match[2])+330*60000).toISOString();
  return {date:ist.slice(0,10),time:ist.slice(11,16)};
}

// Accelya's search result contains only the latest milestone. The order
// detail response contains the full history needed to reconcile part loads.
export function flydubaiOrder(row,payload){
  const data=payload?.data;
  const orders=Array.isArray(data?.order)?data.order:[data];
  for(const order of orders){
    for(const item of order?.orderItems?.orderItem||[]){
      const capacity=item.productInfo?.airCapacity;
      const doc=capacity?.documentInfo;
      if(doc?.documentType!=='AWB'||doc.documentPrefix+'-'+doc.documentNumber!==row.mawb||
        capacity.destination?.code!==row.destination||item.status?.cancelled||item.status?.voided)continue;
      const quantities=capacity.cargoInfo?.quantityInfo;
      const master=quantities?.length===1?quantities[0]:null;
      const total=Number(master?.piece||row.masterPieces);
      if(!Number.isInteger(total)||total<=0)continue;
      const weight=kg(master)||row.weight;
      const result={...row,masterPieces:String(total),pieces:String(total),bags:String(total),
        weight,masterWeight:weight,weightSource:kg(master)?'Flydubai official AWB gross weight':row.weightSource};
      const parts=new Map();
      for(const event of item.fulfillmentInfo?.serviceInfo?.milestone||[]){
        const leg=event.statusData?.itinerary;
        if(event.code?.code!=='ARR'||event.station?.code!==row.destination||
          leg?.offPoint?.code!==row.destination||leg.transportInfo?.carrier!=='FZ')continue;
        const flightNo='FZ'+leg.transportInfo.number;
        const flightDate=leg.departureDateTimeLocal?.schedule?.slice(0,10);
        const q=event.statusData.quantity||leg.quantity;
        const count=Number(q?.piece);
        if(!/^FZ\d{2,4}[A-Z]?$/.test(flightNo)||!Number.isInteger(count)||count<=0||count>total)continue;
        const actual=eventTime(leg,event,row.destination);
        const partKey=['FZ-ARR',flightNo,flightDate||actual?.date,count].join('|');
        if(!actual&&parts.has(partKey))continue;
        parts.set(partKey,{partKey,flightNo,flightDate,pieces:String(count),weight:kg(q),
          totalPieces:String(total),totalWeight:weight,status:'ARRIVED',arrivalIsActual:true,
          arrivalTimeZone:'IST',arrivalDate:actual?.date||'',arrivalTime:actual?.time||'',
          arrivalTimeSource:'Flydubai official destination ARR',arrivalStation:row.destination});
      }
      if(!parts.size)return result;
      return applyParts(result,[...parts.values()]);
    }
  }
  return null;
}

function applyParts(row,parts){
  const total=Number(row.masterPieces);
  const arrived=parts.reduce((sum,p)=>sum+Number(p.pieces),0);
  if(arrived>total)return {...row,status:'PART ARRIVED',arrivalIsActual:false,arrivalDate:'',arrivalTime:''};
  const complete=arrived===total;
  const split=parts.length>1||!complete;
  parts.sort((a,b)=>(a.arrivalDate+a.arrivalTime).localeCompare(b.arrivalDate+b.arrivalTime));
  const last=parts.at(-1);
  const date=complete?last.arrivalDate:'';
  const time=complete&&parts.every(p=>p.arrivalDate&&p.arrivalTime)?last.arrivalTime:'';
  return {...row,flightNo:last.flightNo,finalFlightNo:last.flightNo,finalFlightDate:last.flightDate||row.finalFlightDate,
    status:complete?'ARRIVED':'PART ARRIVED',arrivalIsActual:complete,arrivalEstimate:false,
    arrivalDate:date,arrivalTime:time,arrivalTimeZone:'IST',arrivalTimeSource:last.arrivalTimeSource,
    arrivalStation:row.destination,currentLocation:row.destination,arrivalVerifiedAbsent:false,
    arrivedPieces:String(arrived),remainingPieces:String(total-arrived),
    partLoad:split,isPartLoad:split,partShipments:split?parts:[],
    flydubaiEvidence:{...row.flydubaiEvidence,structuredArr:true,finalArrivalConfirmed:complete,
      finalArrivalEventDate:date,finalArrivalEventTime:time}};
}

const confirmed=r=>r?.arrivalIsActual===true&&r.arrivalDate&&r.arrivalTime;
export function mergeFlydubaiArrival(saved,fresh){
  let row={...fresh};
  const prior=saved.partShipments||[];
  if(prior.length&&row.partLoad){
    const parts=new Map(prior.map(p=>[p.partKey,p]));
    for(const p of row.partShipments){
      const old=parts.get(p.partKey);
      if(!confirmed(old)||confirmed(p))parts.set(p.partKey,{...p,weight:p.weight||old?.weight||''});
    }
    row=applyParts(row,[...parts.values()]);
  }
  if((confirmed(saved)&&(!confirmed(row)||row.partLoad&&!saved.partLoad))||
    ((prior.length||saved.flydubaiEvidence?.structuredArr)&&!row.flydubaiEvidence?.structuredArr)){
    row.partShipments=prior;
    row.partLoad=Boolean(saved.partLoad);
    row.isPartLoad=Boolean(saved.isPartLoad);
    for(const key of ['arrivalDate','arrivalTime','arrivalIsActual','arrivalEstimate','arrivalTimeZone',
      'arrivalStation','arrivalTimeSource','arrivalVerifiedAbsent','currentLocation','flightNo','finalFlightNo',
      'finalFlightDate','status','flydubaiEvidence','partShipments','partLoad','isPartLoad','arrivedPieces','remainingPieces'])
      if(Object.hasOwn(saved,key))row[key]=saved[key];
  }
  if(!row.weightSource&&saved.weightSource?.startsWith('Flydubai')){
    row.weight=saved.weight;
    row.masterWeight=saved.masterWeight;
    row.weightSource=saved.weightSource;
  }
  const mail=p=>saved.shipmentType==='EXPORT'?'':importMailSixHoursBefore(p.arrivalDate,p.arrivalTime);
  if(row.partShipments){
    row.partShipments=mergePartCustoms(mergePartMail(row.partShipments,prior),prior)
      .map(p=>({...p,mailTime:mail(p)}));
  }
  return {...row,arrivalDate:row.arrivalDate||'',arrivalTime:row.arrivalTime||'',mailTime:mail(row)};
}
