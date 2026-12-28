import {ledgerAwb,ledgerWeight,paise,moneyFromPaise} from './importClientLedger.js';
import {confirmedExportHandoverDate} from './exportHandoverAccounting.js';

export const exportClientKey=value=>String(value||'').trim().replace(/\s+/g,' ').toUpperCase();
export const clientName=d=>String(d.clientName||'').trim()||String(d.client||'').trim()||'Unassigned Client';
export function validOpening(value){
  const raw=String(value??'').trim();
  return /^-?\d{1,10}(?:\.\d{1,2})?$/.test(raw)?Number(raw):null;
}
export function validEiciAmount(value){
  const n=validOpening(value);
  return n!==null&&n>=0?n:null;
}
export const gst=value=>moneyFromPaise(Math.round(paise(value)*18/100));

// Build from live masters so changes in weight or EICI replace the original charge.
// Legacy receipts belong to a MAWB. New receipts belong directly to the client.
export function exportLedgers(shipments,eici,openings,receipts){
  const clients=new Map(),owners=new Map();
  const fees=new Map(eici.map(r=>[ledgerAwb(r.awb),Number(r.amount)]));
  function get(name){
    const key=exportClientKey(name);
    if(!clients.has(key))clients.set(key,{key,name,account:0,cash:0,entries:[]});
    return clients.get(key);
  }
  for(const {awb:raw,data:d} of shipments){
    const awb=ledgerAwb(raw);
    if(!awb||owners.has(awb)||String(d?.shipmentType).toUpperCase()!=='EXPORT')continue;
    const c=get(clientName(d));
    const dhl=/\bDHL\b/i.test(c.key);
    owners.set(awb,c);
    const weight=ledgerWeight(d),fee=fees.get(awb)??null;
    c.entries.push({awb,date:confirmedExportHandoverDate(d),weight,
      gross:weight===null?null:moneyFromPaise(paise(weight*(dhl?19:2))),
      commission:weight===null?null:moneyFromPaise(paise(weight*(dhl?8:0))),
      cashCharge:weight===null?null:moneyFromPaise(paise(weight*(dhl?0:4))),
      fee,tax:fee===null?null:gst(fee)});
  }
  for(const r of openings){
    const c=get(r.client_key);
    c.account=Number(r.account);
    c.cash=Number(r.cash);
  }
  for(const r of receipts){
    const c=r.client_key?get(r.client_key):owners.get(ledgerAwb(r.awb));
    if(c)c.entries.push({id:r.id,date:r.payment_date,mode:r.mode,paid:Number(r.amount),
      legacyAwb:ledgerAwb(r.awb),remarks:r.remarks});
  }
  return [...clients.values()].sort((a,b)=>a.name.localeCompare(b.name)).map(c=>{
    let account=paise(c.account),cash=paise(c.cash);
    c.entries.sort((a,b)=>(a.date||'9999-99-99').localeCompare(b.date||'9999-99-99','en',{ignorePunctuation:false})||
      Number(!!a.id)-Number(!!b.id)||String(a.awb||a.id).localeCompare(b.awb||b.id));
    for(const e of c.entries){
      const charge=paise(e.gross)-paise(e.commission)+paise(e.fee)+paise(e.tax);
      if(e.awb){
        e.accountCharge=moneyFromPaise(charge);
        e.mawbAmount=moneyFromPaise(charge+paise(e.cashCharge));
      }
      account+=charge;
      cash+=paise(e.cashCharge);
      if(e.mode==='ACCOUNT')account-=paise(e.paid);
      if(e.mode==='CASH')cash-=paise(e.paid);
      e.accountDue=moneyFromPaise(account);
      e.cashDue=moneyFromPaise(cash);
      e.balance=moneyFromPaise(account+cash);
    }
    return {...c,accountDue:moneyFromPaise(account),cashDue:moneyFromPaise(cash),balance:moneyFromPaise(account+cash)};
  });
}
