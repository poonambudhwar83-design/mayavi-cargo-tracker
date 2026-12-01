import {dateValue} from './oldGrowwStatement.mjs';
// Date conversion repeats across thousands of option fills; cache within each extraction.
const cachedDate=(v,cache)=>{const k=String(v??'');if(!cache.has(k))cache.set(k,dateValue(v));return cache.get(k);};
const norm=v=>String(v??'').toLowerCase().replace(/₹|\(rs\.?\)|\(inr\)/g,'').replace(/[^a-z0-9]/g,'');
const aliases={stock:['stockname','stock','symbol','tradingsymbol','companyname','securityname','scripname'],isin:['isin'],quantity:['quantity','qty','soldquantity','sellquantity'],buyDate:['buydate','purchasedate'],sellDate:['selldate','saledate','exitdate'],buyPrice:['buyprice','averagebuyprice','avgbuyprice'],sellPrice:['sellprice','averagesellprice','avgsellprice'],buyValue:['buyvalue','purchasevalue','buyamount','costofacquisition'],sellValue:['sellvalue','salevalue','sellamount','saleconsideration'],gross:['realisedpl','realizedpl','realisedprofitloss','realizedprofitloss','realisedpnl','realizedpnl','grosspl','grosspnl','grossprofitloss'],net:['netpl','netpnl','netprofitloss','netrealisedpl','netrealizedpl'],charges:['totalcharges','charges','totalfees'],remark:['remark','remarks','tradetype','producttype']};
const value=v=>v&&typeof v==='object'&&!(v instanceof Date)?v.result??v.text??(v.richText||[]).map(x=>x.text).join(''):v;
const str=v=>String(value(v)??'').trim();
function num(v){const raw=value(v);if(raw==null||raw==='')return null;const s=String(raw).trim().replace(/[₹,]/g,'').replace(/^\((.+)\)$/,'-$1');if(!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s))return null;const n=Number(s);return Number.isFinite(n)&&Math.abs(n)<1e11?n:null;}
const cents=v=>{const n=num(v);return n==null?null:Math.round(n*100);};
function day(v,date1904,cache){const x=value(v);if(x instanceof Date)return cachedDate(x.toISOString().slice(0,10),cache);if(typeof x==='number'&&x>10000&&x<80000){const base=date1904?Date.UTC(1904,0,1):Date.UTC(1899,11,30);return cachedDate(new Date(base+Math.floor(x)*86400000).toISOString().slice(0,10),cache);}const s=str(x).replace(/^(\d{4}-\d\d-\d\d)[ T].*$/,'$1');return cachedDate(s,cache);}
export function extractEquitySheets(sheets,date1904=false,segment='equity'){
 const headerAliases=segment==='fno'?{...aliases,stock:[...aliases.stock,'contract','contractname','instrument','instrumentname','scrip','tradingsymbol','derivativesymbol'],quantity:[...aliases.quantity,'tradedquantity','netquantity','lots'],gross:[...aliases.gross,'profitloss','profitandloss','realisedprofitandloss','realizedprofitandloss','realisedpnlrs','pnl','pl'],buyValue:[...aliases.buyValue,'totalbuyvalue','totalbuyamount'],sellValue:[...aliases.sellValue,'totalsellvalue','totalsellamount'],expiry:['expiry','expirydate'],strike:['strike','strikeprice'],optionType:['optiontype','option','instrumenttype'],exchange:['exchange']}:aliases;
 const result=[],warnings=[],dateCache=new Map();
 for(const sheet of sheets){let map=null,section='',active=false,rows=[],issues=[];
 for(let i=0;i<sheet.rows.length;i++){
 const cells=Array.from(sheet.rows[i],x=>x??''),sourceRow=sheet.rowNumbers?.[i]??i+1,labels=cells.map(norm),next={};
 for(const [key,opts] of Object.entries(headerAliases)){const pos=labels.findIndex(x=>opts.includes(x));if(pos>=0)next[key]=pos;}
 if(next.stock!=null&&(next.gross!=null||next.net!=null)){
 map=next;active=true;continue;
 }
 const first=cells.map(str).filter(Boolean)[0]||'';
 if(!first)continue;
 if(/^(?:total|grand total|subtotal|summary|unrealised|unrealized)\b/i.test(first)){active=false;map=null;continue;}
 if(!active||!map){if(/^(?:intraday|delivery|short term|long term|mtf)/i.test(first))section=first.slice(0,80);continue;}
 const at=k=>map[k]==null?null:cells[map[k]],stock=str(at('stock'));
 if(!stock||/^(?:total|grand total|subtotal|summary)\b/i.test(stock)){active=false;map=null;continue;}
 const gross=cents(at('gross')),net=cents(at('net')),charges=cents(at('charges')),buyValue=cents(at('buyValue')),sellValue=cents(at('sellValue')),sellDate=day(at('sellDate'),date1904,dateCache),buyDate=day(at('buyDate'),date1904,dateCache),quantity=num(at('quantity'));
 if(gross==null&&net==null){issues.push('Row '+sourceRow+': missing numeric realized P&L');continue;}
 if(charges!=null&&charges<0){issues.push('Row '+sourceRow+': negative charges need review');continue;}
 if(gross!=null&&net!=null&&charges!=null&&Math.abs(gross-charges-net)>2){issues.push('Row '+sourceRow+': gross / charges / net differ');continue;}
 rows.push({stock:stock.slice(0,160),isin:str(at('isin')).slice(0,30),quantity,buyDate:buyDate||null,sellDate:sellDate||null,buyPrice:num(at('buyPrice')),sellPrice:num(at('sellPrice')),buyValue,sellValue,gross,charges,net:net??(gross!=null&&charges!=null?gross-charges:null),remark:(str(at('remark'))||section).slice(0,160),sourceRow,...(segment==='fno'?{expiry:day(at('expiry'),date1904,dateCache)||null,strike:num(at('strike')),optionType:str(at('optionType')).slice(0,30),exchange:str(at('exchange')).slice(0,20)}:{})});
 }
 if(rows.length||issues.length)result.push({name:sheet.name,rows,issues});
 }
 if(!result.length)warnings.push('No recognized stock name and realized/net P&L header found. Upload the actual Groww Stocks P&L workbook; summary and holdings files are not imported.');
 return {sheets:result,warnings};
}
export function reportTotals(rows,reportCharges=null){
 const sum=k=>rows.length&&rows.every(r=>r[k]!=null)?rows.reduce((s,r)=>s+r[k],0):null;
 const gross=sum('gross'),rowCharges=sum('charges'),rowNet=sum('net'),charges=rowCharges??reportCharges;
 return {gross,charges,net:rowNet??(gross!=null&&charges!=null?gross-charges:null),buyValue:sum('buyValue'),sellValue:sum('sellValue')};
}
