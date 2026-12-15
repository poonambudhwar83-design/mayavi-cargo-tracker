// Limited to the four carriers whose browser and persistence paths share this policy.
export const managedCarrier=id=>/^(098|125|235|738)-?\d{8}$/.test(String(id));
const positive=v=>Number(String(v??'').replace(/,/g,''))>0;
export function movementPatch(live,stored={}){
  const patch={...live};
  for(const [k,v] of Object.entries(patch)){
    if(['trackingError','manualHint'].includes(k))continue;
    if(v==null||typeof v==='string'&&!v.trim()||Array.isArray(v)&&!v.length||
      /^(?:(?:master|total)?(?:bags|pieces|weight))$/i.test(k)&&!positive(v))delete patch[k];
  }
  const count=patch.pieces||patch.bags||patch.masterPieces||patch.totalPieces;
  if(!patch.weight&&(patch.masterWeight||patch.totalWeight))patch.weight=patch.masterWeight||patch.totalWeight;
  if(count)patch.bags=patch.pieces=count;
  if(patch.status==='TRACKING'&&stored.status)delete patch.status;
  for(const leg of ['arrival','departure']){
    if(stored[leg+'IsActual']===true&&patch[leg+'IsActual']!==true){
      for(const field of ['Date','Time','IsActual','Estimate','TimeSource','TimeZone','VerifiedAbsent'])delete patch[leg+field];
      if(leg==='arrival'||!patch.arrivalIsActual)delete patch.status;
    }
  }
  if(Array.isArray(patch.partShipments)){
    patch.partShipments=patch.partShipments.map(part=>{
      const previous=stored.partShipments?.find(x=>x.partId&&x.partId===part.partId&&x.flightNo===part.flightNo&&x.flightDate===part.flightDate);
      if(!previous)return part;
      const merged={...part};
      for(const key of ['bags','pieces','weight'])if(!positive(part[key])&&positive(previous[key]))merged[key]=previous[key];
      return merged;
    });
  }
  if(stored.partShipments?.length&&!patch.partShipments?.length){
    delete patch.partLoad;delete patch.isPartLoad;
  }
  return patch;
}

export function retryDue(data,now){
  const last=Date.parse(data.backendCronAttemptAt||'');
  const failures=Math.min(3,Number(data.carrierFailures)||0);
  return !failures||!Number.isFinite(last)||now-last>=600000*2**failures;
}

// Keep physical parts in storage. Collapse only a fully reconciled final flight in the view.
export function unifiedArrival(row){
  const parts=row.partShipments;
  if(!managedCarrier(row.mawb)||!Array.isArray(parts)||parts.length<2)return null;
  const first=parts[0],count=Number(row.masterPieces||row.totalPieces),kg=Number(row.masterWeight||row.totalWeight);
  if(!first?.flightNo||!first.flightDate||!first.arrivalDate||!row.destination||!count||!kg)return null;
  const ids=new Set();
  for(const p of parts){
    const id=p?.partKey||p?.partId;
    if(!id||ids.has(id)||!positive(p.pieces)||!positive(p.weight)||p.arrivalIsActual!==true||
      (p.arrivalStation||p.arrivalAirport||p.airport||p.destination)!==row.destination||
      p.flightNo!==first.flightNo||p.flightDate!==first.flightDate||p.arrivalDate!==first.arrivalDate||
      p.customsCleared!==first.customsCleared||p.mailSent!==first.mailSent)return null;
    ids.add(id);
  }
  if(parts.reduce((s,p)=>s+Number(p.pieces),0)!==count||
    Math.abs(parts.reduce((s,p)=>s+Number(p.weight),0)-kg)>0.001)return null;
  return {...row,flightNo:first.flightNo,flightDate:first.flightDate,arrivalDate:first.arrivalDate,
    arrivalTime:parts.map(p=>p.arrivalTime).filter(Boolean).sort().at(-1)||row.arrivalTime,
    arrivalIsActual:true,status:row.status==='DELIVERED'?'DELIVERED':'ARRIVED',
    bags:String(count),pieces:String(count),weight:String(kg)};
}
