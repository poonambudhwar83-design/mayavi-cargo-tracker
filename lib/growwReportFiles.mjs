import {dateValue,amount, classify} from './oldGrowwStatement.mjs';
const cell=v=>v instanceof Date?v.toISOString().slice(0,10):v&&typeof v==='object'?String(v.result??v.text??(v.richText||[]).map(x=>x.text).join('')):String(v??'').trim();
const norm=v=>cell(v).toLowerCase().replace(/[^a-z0-9]/g,'');
export function balanceDraft(sheets){
 const rows=[],issues=[];
 const dateLabels=['transactiondate','date','tradedate'],debitLabels=['debit','debitrs','debitinr','debitamount'],creditLabels=['credit','creditrs','creditinr','creditamount'],balanceLabels=['closingbalance','balance','balancers','balanceinr','runningbalance','closingbalancers'];
 for(const sheet of sheets){
 let m=null;
 for(let i=0;i<sheet.rows.length;i++){
 const r=sheet.rows[i],n=r.map(norm),find=names=>n.findIndex(x=>names.includes(x));
 const h={date:find(dateLabels),settle:find(['settlementdate']),settlementNo:find(['settlementno','settlementnumber']),credit:find(creditLabels),debit:find(debitLabels),balance:find(balanceLabels),segment:find(['segment','segmenttype']),description:find(['description','particulars','particularsnarration','narration'])>=0?find(['description','particulars','particularsnarration','narration']):find(['transactiontype']),voucher:find(['voucherno','vouchernumber','transactionid','reference'])};
 if(h.date>=0&&h.credit>=0&&h.debit>=0&&h.balance>=0){m=h;continue;}
 if(!m)continue;
 const at=k=>m[k]>=0?cell(r[m[k]]):'',tradeDate=dateValue(at('date')),date=dateValue(at('settle'))||tradeDate;
 if(!date){if(at('date')&&/\d/.test(at('date'))&&!/total|closing|opening|page/i.test(at('date')))issues.push(sheet.name+' row '+(i+1)+': date not recognized');continue;}
 const tidy=v=>/^[-–—]$/.test(v)?'':v.replace(/[₹,]/g,'');
 const credit=tidy(at('credit')),debit=tidy(at('debit')),balance=tidy(at('balance'));
 let d,c,b;try{d=amount(debit,true)??0;c=amount(credit,true)??0;b=amount(balance,true,true);}catch{issues.push(sheet.name+' row '+(i+1)+': numeric amount unclear');continue;}
 if(d===0&&c===0&&b!=null)continue;
 if((d>0)===(c>0)||b==null){issues.push(sheet.name+' row '+(i+1)+': review debit, credit or closing balance');continue;}
 const segment=at('segment').replace(/_/g,' '),desc=at('description').replace(/_/g,' '),voucher=at('voucher');
 let category=classify(segment+' '+desc);
 if(/(?:payin|pay in|payout|pay out|withdraw)/i.test(segment+' '+desc))category=c>0?'deposit':'withdrawal';
 if(/^(?:payu deposit|razorpay deposit|upi)$/i.test(segment)&&c>0)category='deposit';
 if(/^(?:groww withdraw|stock payout)$/i.test(segment)&&d>0)category='withdrawal';
 if(/^refund withdraw$/i.test(segment)&&c>0)category='other';
 if(/charges/i.test(segment)&&d>0)category='charges';
 if(/stock[s]? settlement|equity settlement/i.test(segment))category=/FNO$/i.test(at('settlementNo'))?'fno_settlement':at('settlementNo')&&!/^N\/?A$/i.test(at('settlementNo'))?'equity_settlement':'review';
 rows.push({date,description:[segment,desc,voucher,tradeDate&&tradeDate!==date?'Trade date '+tradeDate:''].filter(Boolean).join(' | '),category,debit,credit,balance,sourceLine:sheet.name+' row '+(i+1),selected:category!=='review'});
 }
 }
 return {rows,issues};
}
export function pdfBalanceRows(pages){
 const sheets=[],issues=[];
 for(const page of pages){
 const out=[['Transaction Date','Segment Type','Transaction Type','Voucher No','Credit(Rs.)','Debit(Rs.)','Closing Balance']];
 const lines=page.lines;
 // Use the printed positions of the seven fields, not a guessed debit/credit ordering.
 const heads=lines.flatMap((l,i)=>i<lines.findIndex(x=>x.items.some(t=>dateValue(t.str)))||i<12?l.items:[]);
 const locate=(rx)=>heads.find(t=>rx.test(t.str.trim()))?.x;
 const dateX=locate(/^transaction\s*date$/i)??locate(/^transaction$/i),segX=locate(/^segment(?:\s*type)?$/i),typeX=locate(/^transaction\s*type$/i),voucherX=locate(/^voucher(?:\s*no\.?)?$/i),creditX=locate(/^credit(?:\s*\(rs\.?\))?$/i),debitX=locate(/^debit(?:\s*\(rs\.?\))?$/i),balX=locate(/^closing(?:\s*balance)?$/i);
 if([creditX,debitX,balX].some(x=>x==null)||!(creditX<debitX&&debitX<balX)){issues.push('Page '+page.page+': credit/debit/balance headings not recognized');continue;}
 for(const l of lines){
 const ordered=l.items.slice().sort((a,b)=>a.x-b.x),first=ordered[0];if(!first||!dateValue(first.str))continue;
 const nums=ordered.filter(t=>t.x>=creditX-12);const moneyCells=[creditX,debitX,balX].map((x,i)=>{
 const lo=i===0?creditX-12:([creditX,debitX][i-1]+x)/2,hi=i===2?Infinity:(x+[debitX,balX][i])/2;
 return nums.filter(t=>t.x>=lo&&t.x<hi).map(t=>t.str).join('').trim();
 });
 if(moneyCells.some(x=>!x)){issues.push('Page '+page.page+' '+first.str+': incomplete amount cells');continue;}
 const segment=segX==null?'':ordered.filter(t=>t.x>=segX-8&&t.x<segX+70).map(t=>t.str).join(' '),description=typeX==null?'':ordered.filter(t=>t.x>=typeX-6&&t.x<typeX+30).map(t=>t.str).join(' '),voucher=voucherX==null?'':ordered.filter(t=>t.x>=voucherX-8&&t.x<creditX-12).map(t=>t.str).join(' ');
 out.push([first.str,segment,description,voucher,...moneyCells]);
 }
 if(out.length>1)sheets.push({name:'PDF page '+page.page,rows:out});else issues.push('Page '+page.page+': no recognized ledger rows');
 }
 const draft=balanceDraft(sheets);return {rows:draft.rows,issues:[...issues,...draft.issues]};
}
export {cell};
