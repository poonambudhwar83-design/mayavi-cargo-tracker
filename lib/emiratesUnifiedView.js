// Emirates 176 current-physical-leg projection. Raw shipment and finance records remain unchanged.
function clean(v){return String(v??'').trim().toUpperCase()}
function numeric(v){const t=String(v??'').replace(/,/g,'').trim();return /^\d+(?:\.\d+)?$/.test(t)?Number(t):null}
function flight(v){const m=clean(v).replace(/[- ]/g,'').match(/^EK0*(\d{1,4}[A-Z]?)$/);return m?'EK'+m[1]:''}
function physicalId(p){return String(p.partKey||p.partId||'').trim()}
function same(items,get){const v=get(items[0]);return Boolean(v&&items.every(x=>get(x)===v))}
export function consolidatedEmiratesMovement(row={},awbValue=''){
  if(!String(awbValue||row.mawb||row.awb||'').replace(/\D/g,'').startsWith('176'))return null;
  if(!['IMPORT','OTHER_COUNTRIES_IMPORT'].includes(clean(row.shipmentType||'IMPORT')))return null;
  const parts=Array.isArray(row.partShipments)?row.partShipments:[];
  if(parts.length<2||parts.some(p=>!p||!physicalId(p)))return null;
  if(new Set(parts.map(physicalId)).size!==parts.length)return null;
  const qty=parts.map(p=>[numeric(p.pieces??p.bags),numeric(p.weight)]);
  if(qty.some(([p,w])=>!Number.isInteger(p)||p<=0||w===null||w<=0))return null;
  // Identical quantities without an independent physical identity may be repeated cards.
  if(new Set(qty.map(q=>q.join('|'))).size!==qty.length)return null;
  const totalPieces=numeric(row.totalPieces??row.masterPieces??row.totalBags);
  const totalWeight=numeric(row.totalWeight??row.masterWeight);
  if(!totalPieces||!totalWeight||qty.reduce((s,q)=>s+q[0],0)!==totalPieces||
      Math.abs(qty.reduce((s,q)=>s+q[1],0)-totalWeight)>0.05)return null;
  const station=p=>clean(p.currentAirport||p.eventStation||p.arrivalAirport);
  const date=p=>String(p.flightDate||'').trim();
  if(!same(parts,p=>flight(p.flightNo))||!same(parts,date)||!same(parts,station)||
    !/^20\d{2}-\d{2}-\d{2}$/.test(date(parts[0])))return null;
  // Reject contradictory route evidence; older official Emirates part rows have
  // only the actual flight and station, not the explicit origin/destination pair.
  for(const get of [p=>clean(p.flightOrigin||p.departureOrigin),p=>clean(p.flightDestination||p.arrivalAirport)]){
    if(new Set(parts.map(get).filter(Boolean)).size>1)return null;
  }
  const dest=clean(row.destination), first=parts[0], airport=station(first);
  if(!dest||!airport)return null;
  const arrived=airport===dest&&parts.every(p=>p.arrivalIsActual===true&&clean(p.status)==='ARRIVED'&&p.arrivalDate&&p.arrivalTime);
  const received=airport!==dest&&parts.every(p=>p.arrivalIsActual!==true&&clean(p.status)==='IN TRANSIT'&&
      (['ARR','RCF'].includes(clean(p.sourceStatus))||clean(p.remarks)===`PART SHIPMENT RECEIVED AT ${airport}`));
  const departed=parts.every(p=>p.arrivalIsActual!==true&&clean(p.status)==='DEPARTED'&&
      (p.departureIsActual===true||clean(p.sourceStatus)==='DEP'));
  if(!arrived&&!received&&!departed)return null;
  if(!arrived&&row.arrivalIsActual===true)return null;
  if(arrived&&flight(row.flightNo)&&flight(row.flightNo)!==flight(first.flightNo))return null;
  if(arrived&&!same(parts,p=>String(p.arrivalDate||'')))return null;
  // Keep mixed operational clearance in separate rows until it is reconciled.
  const cleared=parts.every(p=>p.customsCleared===true);
  if(parts.some(p=>p.customsCleared===true)&&!cleared)return null;
  const latestArrival=[...parts].sort((a,b)=>(String(a.arrivalDate)+'T'+String(a.arrivalTime)).localeCompare(String(b.arrivalDate)+'T'+String(b.arrivalTime))).at(-1);
  const useMasterArrival=arrived&&row.arrivalIsActual===true&&flight(row.flightNo)===flight(first.flightNo)&&row.arrivalDate===first.arrivalDate&&row.arrivalTime;
  const status=arrived?'ARRIVED':departed&&clean(first.flightDestination)===dest?'DEPARTED':'IN TRANSIT';
  return {...row,bags:String(totalPieces),pieces:String(totalPieces),weight:String(totalWeight),
    totalPieces,totalWeight,partLoad:false,isPartLoad:false,status,
    flightNo:first.flightNo,flightDate:first.flightDate,
    arrivalIsActual:arrived,arrivalEstimate:!arrived&&row.arrivalIsActual!==true&&Boolean(row.arrivalDate&&row.arrivalTime),
    arrivalDate:arrived?(useMasterArrival?row.arrivalDate:latestArrival.arrivalDate):(row.arrivalDate||''),
    arrivalTime:arrived?(useMasterArrival?row.arrivalTime:latestArrival.arrivalTime):(row.arrivalTime||''),
    arrivedPieces:arrived?totalPieces:0,arrivedWeight:arrived?totalWeight:0,
    pendingPieces:arrived?0:totalPieces,pendingWeight:arrived?0:totalWeight,
    customsCleared:cleared,customsClearedAt:cleared?parts.map(p=>p.customsClearedAt||'').sort().at(-1):'',
    mailSent:parts.every(p=>p.mailSent===true),
    _emiratesConsolidated:true,
    loadStatus:arrived?'Complete Load Arrived':'Complete Load — '+airport,
    discrepancy:'',
    remarks:`COMPLETE LOAD · ${totalPieces}/${totalPieces} bags · ${totalWeight} kg · ${first.flightNo} · ${airport} · ${parts.length} historical movements retained`
  };
}
export function emiratesPartFinancials(awb,parts,master={},records=[]){
  const keys=parts.map(p=>awb+'::'+physicalId(p));
  if(keys.length<2||new Set(keys).size!==keys.length||parts.some(p=>!physicalId(p)))return null;
  const relevant=records.filter(r=>String(r.awb).replace(/\D/g,'')===awb);
  const byKey=new Map(relevant.map(r=>[r.part_key,r]));
  const foreign=relevant.some(r=>!keys.includes(r.part_key));
  const result={locked:relevant.length>0,notes:[]};
  if(foreign||byKey.size!==relevant.length){
    return {...result,locked:true,duty:'',extra:'',notes:['Unmatched historical financial keys; use source parts to reconcile.']};
  }
  const sumField=(field,requireAll)=>{
    const values=keys.map(k=>numeric(byKey.get(k)?.[field]));
    const known=values.filter(v=>v!==null);
    if(!known.length)return master[field]==null?'':String(master[field]);
    if(requireAll&&known.length!==keys.length){result.notes.push('Some part Duty is missing; no consolidated profit calculated.');return ''}
    const cents=field==='total_duty'?100:10000;
    const sum=known.reduce((s,v)=>s+Math.round(v*cents),0)/cents;
    if(master[field]!=null&&Math.abs(Number(master[field])-sum)>1/cents)result.notes.push('Legacy master '+field+' differs from saved part sum; it was preserved and not added twice.');
    return String(sum);
  };
  result.duty=sumField('total_duty',true);
  result.extra=sumField('excess_weight',false);
  return result;
}
