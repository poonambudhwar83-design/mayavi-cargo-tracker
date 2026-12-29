import {consolidatedKuwaitDeparture} from './kuwaitUnifiedView.js';
// Workbook values are restricted to three columns. Never infer costs from components.
const headers = {
  mawb: ['mawb','mawbno','mawbnumber','masternumber','masterno','master','mawbdate','masternumbermawb'],
  expense: ['totalexpense','totalexpenseinr','totalexpenses','totalexpensesinr'],
  weight: ['totalweight','totalweightkg','totalweightkgs','totalwt','totalwtkg','weightkg','weightkgs','weight','wtkg','grossweightkg','loadkg','kg','kgs','totalkg','totalkgs','loadkgs','wt','wtkgs','weightinkg','totalweightinkg']
};
function value(cell) {
  if (cell && typeof cell === 'object') {
    if (cell.richText) return cell.richText.map(r=>r.text).join('');
    return cell.result ?? cell.text ?? '';
  }
  return cell ?? '';
}
function header(cell) {
  return String(value(cell)).toLowerCase().replace(/[\s₹()/_.:-]/g,'');
}
function master(cell) {
  const raw = typeof cell==='number' && Number.isSafeInteger(cell)
    ? String(cell).padStart(11,'0') : String(cell).trim();
  const digits = raw.replace(/[\s‐‑–-]/g,'');
  return /^\d{11}$/.test(digits) && !/^0+$/.test(digits) ? digits : '';
}
function decimal(input, places) {
  const s=String(input).trim();
  if(!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d+)?$/.test(s))return null;
  const n=Number(s.replaceAll(',',''))*10**places;
  const rounded=Math.round(n);
  return Number.isSafeInteger(rounded)&&Math.abs(n-rounded)<0.00001 ? rounded : null;
}
const kgUnits=v=>decimal(String(v??'').replace(/\s*kgs?$/i,''),4);

// The ledger can put flight numbers and bag counts in the same cell as kg.
// Accept one explicitly labelled kg quantity only, never a bare flight or bag count.
function loadWeight(cell){
  const matches=[...String(cell).matchAll(/(?:^|[\s·•|:])(\d[\d,]*(?:\.\d+)?)\s*kgs?\b/gi)];
  return matches.length===1 ? kgUnits(matches[0][1]) : null;
}

export function readExpenses(sheets) {
  const entries=new Map(), errors=[], sources=[];
  let duplicates=0,blankExpenses=0;
  for(const sheet of sheets) {
    if(sheet.state==='hidden'||sheet.state==='veryHidden')continue;
    let columns,combinedLoad=false;
    sheet.eachRow((row,line)=>{
      const location=sheet.name+' · row '+line;
      if(!columns){
        if(line>50)return;
        const labels=row.values.map(header);
        const found={};
        for(const [key,names] of Object.entries(headers)){
          const matches=[];
          labels.forEach((label,i)=>{if(names.includes(label))matches.push(i)});
          if(key==='weight'&&!matches.length){
            labels.forEach((label,i)=>{if(label==='flightload')matches.push(i)});
            combinedLoad=matches.length===1;
          }
          if(!matches.length)return;
          if(matches.length>1)throw Error(location+' has ambiguous '+key+' headers.');
          found[key]=matches[0];
        }
        columns=found;
        sources.push(location+' — '+Object.values(columns).map(i=>value(row.getCell(i).value)).join(' · '));
        return;
      }
      const get=key=>value(row.getCell(columns[key]).value);
      const raw=get('mawb');
      if(!String(raw).trim()&&!String(get('expense')).trim())return;
      if(/^(grand\s*)?totals?\s*:?$/i.test(String(raw).trim()))return;
      const awb=master(raw)||master(String(raw).trim().replace(/\s+\d{1,2}[-/](?:[a-z]{3}|\d{1,2})[-/]\d{2,4}$/i,''));
      if(awb&&row.getCell(columns.expense).value==null){blankExpenses++;return}
      const paise=decimal(String(get('expense')).replace(/^\s*(₹|INR|Rs\.?)\s*/i,''),2);
      const units=combinedLoad?loadWeight(get('weight')):kgUnits(get('weight'));
      if(!awb||paise===null){
        errors.push(location+' — invalid '+(!awb?'MAWB':'Total Expense'));
        return;
      }
      const first=entries.get(awb);
      if(!first){entries.set(awb,{awb,paise,units});return}
      const old=first.units===units?first:first.otherParts?.get(units);
      if(old){
        if(old.paise!==paise)throw Error(location+' — conflicting duplicates for '+awb+'. No changes saved.');
        duplicates++;
      }else{
        first.otherParts??=new Map();
        first.otherParts.set(units,{paise,units});
      }
    });
  }
  if(!sources.length)throw Error('Expected Master Number / MAWB, Total Expense and Total Weight (or Flight / Load with kg) together in the first 50 rows.');
  if(!entries.size)throw Error(errors[0]||'No expense rows found.');
  return {entries,errors,sources,duplicates,blankExpenses};
}

// Divide in integer paise and give residual paise to the largest fractional shares.
function distribute(parts,paise,units){
  const denominator=BigInt(units);
  const shares=parts.map(p=>{
    const product=BigInt(p.units)*BigInt(paise);
    return {key:p.rowKey,amount:Number(product/denominator),fraction:product%denominator};
  });
  shares.sort((a,b)=>Number(b.fraction-a.fraction)||a.key.localeCompare(b.key));
  const extra=paise-shares.reduce((sum,p)=>sum+p.amount,0);
  return Object.fromEntries(shares.map((p,i)=>[p.key,p.amount+(i<extra?1:0)]));
}

export function planExpenses(parsed,shipments,physicalRows){
  const {entries,errors,sources,duplicates}=parsed;
  const summary={masters:entries.size,matched:0,full:0,parts:0,unmatched:[],mismatches:[],
    uploaded:0,allocated:0,blankExpenses:parsed.blankExpenses||0,errors:[...errors],sources,duplicates};
  const existing=new Map(),updates=[];
  for(const shipment of shipments){
    const awb=master(shipment.awb);
    if(existing.has(awb))throw Error('Multiple database masters for '+awb+'. No changes saved.');
    existing.set(awb,shipment);
  }
  for(const first of entries.values()){
    const {awb}=first;
    const lines=[first,...(first.otherParts?.values()??[])];
    summary.uploaded+=lines.reduce((sum,line)=>sum+line.paise,0);
    if(!Number.isSafeInteger(summary.uploaded))throw Error('Workbook total too large.');
    const shipment=existing.get(awb);
    if(!shipment){summary.unmatched.push(awb);continue}
    summary.matched++;
    const data=shipment.data;
    const consolidated=awb.startsWith('229')&&consolidatedKuwaitDeparture({...data,mawb:awb});
    const parts=physicalRows(data,awb,!consolidated).filter(p=>!p._saudiaPendingVirtual)
      .map(p=>({...p,units:kgUnits(p.weight)}));
    if(!parts.length||parts.some(p=>!p.units)){
      summary.errors.push(awb+' — missing, invalid or zero weight. Skipped.');
      continue;
    }
    const combined=parts.reduce((sum,p)=>sum+p.units,0);
    const whole=lines.find(line=>line.units===combined);
    if(whole&&lines.length>1){
      summary.errors.push(awb+' — master total and individual weights overlap. Skipped.');
      continue;
    }
    if(whole){
      const amounts=distribute(parts,whole.paise,combined);
      if(parts.length===1&&parts[0].rowKey===awb)summary.full++;
      else summary.parts+=parts.length;
      summary.allocated+=whole.paise;
      updates.push({awb:shipment.awb,version:shipment.version,amounts});
      continue;
    }
    const amounts={},warnings=[];
    for(const {units,paise} of lines){
      if(!units){summary.errors.push(awb+' — invalid or zero Excel weight. Skipped.');continue}
      const matches=parts.filter(p=>p.units===units);
      if(matches.length!==1){
        warnings.push(units/10000+' kg '+(matches.length?'matches several parts':'does not match'));
        continue;
      }
      amounts[matches[0].rowKey]=paise;
      summary.parts++;
      summary.allocated+=paise;
    }
    if(warnings.length)summary.mismatches.push(awb+' — '+warnings.join(', ')+'. Mayavi total '+combined/10000+' kg. Unresolved rows skipped.');
    if(Object.keys(amounts).length){
      updates.push({awb:shipment.awb,version:shipment.version,amounts,partial:true});
    }
  }
  summary.unallocated=summary.uploaded-summary.allocated;
  return {updates,summary};
}
