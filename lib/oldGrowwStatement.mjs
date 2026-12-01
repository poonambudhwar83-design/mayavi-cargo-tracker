export const categories={deposit:'Bank → Groww',withdrawal:'Groww → Bank',equity_buy:'Equity purchase',equity_sell:'Equity sale',equity_settlement:'Equity settlement (cash)',fno_settlement:'F&O settlement (cash)',fno_pl:'F&O realized P&L (explicit)',equity_pl:'Equity realized P&L (explicit)',charges:'Brokerage / charges',dividend:'Dividend',other:'Other',review:'Needs classification'};
export function dateValue(v){
 const s=String(v||'').trim(),months=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];let year,month,day,m;
 if((m=s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))){[,year,month,day]=m;}
 else if((m=s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))){[,day,month,year]=m;}
 else if((m=s.match(/^(\d{1,2})[\s-]+([A-Za-z]{3,9})[\s,-]+(\d{4})$/))){day=m[1];month=months.indexOf(m[2].slice(0,3).toUpperCase())+1;year=m[3];}
 else return '';
 const iso=[year,String(month).padStart(2,'0'),String(day).padStart(2,'0')].join('-'),d=new Date(iso+'T00:00:00Z');
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===iso&&iso>='2000-01-01'&&iso<=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'})?iso:'';
}
export function amount(v,optional=false,signed=false){
 const s=String(v??'').trim().replace(/[₹,]/g,'').replace(/^\((.+)\)$/,'-$1');
 if(!s){if(optional)return null;throw Error('Amount required');}
 if(!/^-?(?:\d{1,11}(?:\.\d{1,2})?|\.\d{1,2})$/.test(s)||(!signed&&s.startsWith('-')))throw Error('Invalid amount: '+s.slice(0,30));
 const n=Number(s);if(!Number.isFinite(n)||Math.abs(n)>99999999999.99)throw Error('Amount outside allowed range');
 return Math.round(n*100);
}
export function classify(text){
 const s=String(text).toLowerCase();
 if(/\b(?:brokerage|stt|stamp duty|gst|exchange charges|transaction charges|sebi charges|dp charges|depository charges|interest charged)\b/.test(s))return 'charges';
 if(/\b(?:withdrawal|withdrawn|payout|pay.?out|funds? transferred to bank)\b/.test(s))return 'withdrawal';
 if(/\b(?:deposit|pay.?in|funds? added|added funds|fund transfer from bank|payment received)\b/.test(s))return 'deposit';
 if(/\b(?:dividend)\b/.test(s))return 'dividend';
 const fno=/(?:\bf\s*&\s*o\b|\bfno\b|futures?\b|options?\b|derivatives?\b|\bnfo\b|\bbfo\b)/.test(s),equity=/\b(?:equity|delivery|stocks?|shares?|cash segment)\b/.test(s);
 if(/realized|realised/.test(s)&&/profit|loss|p\s*&\s*l/.test(s)){if(fno)return 'fno_pl';if(equity)return 'equity_pl';}
 if(fno)return 'fno_settlement';
 if(equity&&/\b(?:buy|bought|purchase)\b/.test(s))return 'equity_buy';
 if(equity&&/\b(?:sell|sold|sale)\b/.test(s))return 'equity_sell';
 return 'review';
}
// Draft extraction only; statement layouts vary. Never silently save OCR.
export function parseDraft(text){
 const rows=[],unparsed=[];
 for(const raw of String(text||'').split(/\r?\n/)){
 const line=raw.trim();if(!line)continue;
 const m=line.match(/^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4}|\d{1,2}[\s-]+[A-Za-z]{3,9}[\s,-]+\d{4})\s+(.+)$/);
 if(!m||!dateValue(m[1])){if(/\d/.test(line))unparsed.push(line.slice(0,500));continue;}
 const date=dateValue(m[1]),parts=m[2].split(/\s+/),tail=[];
 while(parts.length&&/^(?:[-—]|[-₹]?\d[\d,]*(?:\.\d{1,2})?|\(\d[\d,]*(?:\.\d{1,2})?\))$/.test(parts.at(-1))&&tail.length<3)tail.unshift(parts.pop());
 const description=parts.join(' '),category=classify(description);
 let debit='',credit='',balance='';
 // Numeric order only accepted as a provisional draft when three printed
 // fields exist. With one-sided rows use explicit transaction direction.
 const clean=v=>v==='-'||v==='—'?'':String(v||'').replace(/[₹,]/g,'');
 if(tail.length===3){[debit,credit,balance]=tail.map(clean);}
 else if(tail.length===2){balance=clean(tail[1]);if(['deposit','equity_sell','dividend'].includes(category))credit=clean(tail[0]);else if(['withdrawal','equity_buy','charges'].includes(category))debit=clean(tail[0]);}
 rows.push({date,description,category,debit,credit,balance,sourceLine:line.slice(0,500)});
 }
 return {rows:rows.slice(0,200),unparsed:unparsed.slice(0,100)};
}
export function validateRow(r){
 const date=dateValue(r.date),description=String(r.description||'').trim().slice(0,500),category=String(r.category||'');
 if(!date||!description||!Object.hasOwn(categories,category)||category==='review')throw Error('Review date, description and classification for every selected row');
 const debit=amount(r.debit,true)??0,credit=amount(r.credit,true)??0,balance=amount(r.balance,true,true);
 if((debit>0)===(credit>0))throw Error('Each transaction needs exactly one positive debit or credit');
 if((['deposit','equity_sell','dividend'].includes(category)&&!credit)||(['withdrawal','equity_buy','charges'].includes(category)&&!debit))throw Error('Debit / credit direction conflicts with category');
 return {date,description,category,debit,credit,balance};
}
export function totals(rows){
 const t={deposit:0,withdrawal:0,equity_buy:0,equity_sell:0,equity_settlement:0,fno_settlement:0,fno_pl:0,equity_pl:0,charges:0,dividend:0,other:0,fno_pl_count:0,equity_pl_count:0};
 for(const r of rows){const debit=Number(r.debit),credit=Number(r.credit),k=r.category;if(!Object.hasOwn(categories,k))continue; if(k==='fno_pl'||k==='equity_pl')t[k+'_count']++;if(['deposit','withdrawal','equity_buy','equity_sell','charges','dividend'].includes(k))t[k]+=debit+credit;else if(Object.hasOwn(t,k))t[k]+=credit-debit;}
 return t;
}

export function transactionIdentity(r){
 return JSON.stringify([r.date,String(r.description||'').trim().toLowerCase().replace(/\s+/g,' '),Number(r.debit),Number(r.credit),r.balance==null?null:Number(r.balance)]);
}
export function duplicateStatus(r,existing){
 const id=transactionIdentity(r);
 if(existing.some(x=>transactionIdentity(x)===id))return 'exact';
 if(existing.some(x=>x.date===r.date&&Number(x.debit)===Number(r.debit)&&Number(x.credit)===Number(r.credit)&&(x.balance==null||r.balance==null||Number(x.balance)===Number(r.balance))))return 'possible';
 return '';
}
