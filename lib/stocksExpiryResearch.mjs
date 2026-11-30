// Mayavi paper research, no broker order execution. Current fee estimates are not historical tax rates.
function round(x){return Math.round(x*100)/100}
function number(x){return x==null||x===''?null:Number.isFinite(Number(x))?Number(x):null}
function minute(t){const d=new Date(t+19800000);return d.getUTCHours()*60+d.getUTCMinutes()}
function regime(row){const m=row.plan_meta?.precisionResearch?.metrics;return number(m?.adx)==null||number(m?.atrRatio)==null?'UNKNOWN':m.atrRatio>2?'HIGH_VOLATILITY':m.adx>=25?'TRENDING':m.adx<20?'RANGE':'TRANSITION'}
export function estimateFees(entry,exit,qty,exchange='NSE'){
 if(![entry,exit,qty].every(Number.isFinite)||entry<=0||exit<0||!Number.isInteger(qty)||qty<=0||!['NSE','BSE'].includes(exchange))return null;
 const buy=entry*qty,sell=exit*qty,turnover=buy+sell;
 const brokerage=40,stt=sell*.0015,stamp=buy*.00003,transaction=turnover*(exchange==='NSE'?.0003503:.000325),sebi=turnover*.000001,ipft=turnover*.000005,gst=.18*(brokerage+transaction+sebi+ipft);
 const charges=brokerage+stt+stamp+transaction+sebi+ipft+gst;
 return {gross:round((exit-entry)*qty),estimatedCharges:round(charges),estimatedNet:round((exit-entry)*qty-charges),model:'Groww published 2026-11-30 rates, 2 executed orders, no settlement or income tax; actual contract note may differ'};
}
export function summarize(rows){
 const verified=rows.filter(r=>!r.coverage_gap&&['STOP','T2','TRAIL_EXIT','TECH_EXIT','TIME_EXIT','T1','CLOSED'].includes(r.status)&&number(r.exit_price)!=null&&number(r.entry)>0);
 const costed=verified.map(r=>estimateFees(number(r.entry),number(r.exit_price),number(r.lot_size),r.symbol==='SENSEX'?'BSE':'NSE')).filter(Boolean);
 const t1=verified.filter(r=>r.target1_at).length,t2=verified.filter(r=>r.target2_at).length;
 return {total:rows.length,verifiedClosed:verified.length,open:rows.filter(r=>r.status==='OPEN').length,excluded:rows.length-verified.length,netSample:costed.length,target1Hits:t1,target2Hits:t2,target1Pct:verified.length?round(100*t1/verified.length):null,target2Pct:verified.length?round(100*t2/verified.length):null,gross:costed.length?round(costed.reduce((s,r)=>s+r.gross,0)):null,estimatedCharges:costed.length?round(costed.reduce((s,r)=>s+r.estimatedCharges,0)):null,estimatedNet:costed.length?round(costed.reduce((s,r)=>s+r.estimatedNet,0)):null,netWinPct:costed.length?round(100*costed.filter(r=>r.estimatedNet>0).length/costed.length):null};
}
export function performanceResearch(rows=[],zero=[],booksZero=[]){
 const base=rows.filter(r=>r.cohort==='CONFIRMED');
 const tagged=base.filter(r=>r.plan_meta?.precisionResearch?.version==='BOOK_RESEARCH_V3'&&r.plan_meta.precisionResearch.decision==='RESEARCH PASS');
 const result={base:summarize(base),mayaviV4:summarize(base.filter(r=>r.plan_meta?.mayaviQuality?.version==='MAYAVI_V4_QUALITY'&&r.plan_meta.mayaviQuality.ok===true)),bookConfirmedSubset:summarize(tagged),zeroToHero:summarize(zero),booksZeroToHero:summarize(booksZero),regimes:{}};
 for(const k of ['TRENDING','RANGE','TRANSITION','HIGH_VOLATILITY','UNKNOWN']){
  const a=summarize(base.filter(r=>regime(r)===k)),b=summarize(tagged.filter(r=>regime(r)===k));
  result.regimes[k]={mayavi:a,bookConfirmedSubset:b,selection:'RESEARCH ONLY — overlapping cohorts; no automatic live strategy switching before out-of-sample validation'};
 }
 return {...result,notes:['Books V3 is a subset, not independent entries. V1/V2 tags excluded from V3 comparison.','Only observed closed trades without coverage gaps count toward verified success; EOD marks and unverified trades excluded.','Paper costs estimated using current rates, one lot and two orders; income tax and monthly API fee excluded.']};
}
export function historicalProxySignal(rows){
 const a=rows.filter(c=>Number.isFinite(Date.parse(c[0]))).sort((x,y)=>Date.parse(x[0])-Date.parse(y[0]));
 if(a.length<5||minute(Date.parse(a[0][0]))!==555||!a.slice(0,3).every((c,i)=>minute(Date.parse(c[0]))===555+i*5))return null;
 const high=Math.max(...a.slice(0,3).map(c=>c[2])),low=Math.min(...a.slice(0,3).map(c=>c[3]));
 for(let i=4;i<a.length;i++){
  const p=a[i-1],c=a[i],t=Date.parse(c[0])+300000;
  if(minute(t)>=870)break;
  if(Date.parse(c[0])-Date.parse(p[0])!==300000)continue;
  const side=p[4]>high&&c[4]>high&&c[4]>c[1]?'CE':p[4]<low&&c[4]<low&&c[4]<c[1]?'PE':null;
  if(side)return {side,signalAt:t,spot:c[4],openingHigh:high,openingLow:low,version:'HISTORICAL_ORB_PROXY_V1'};
 }
 return null;
}
export function replayExpiry(signal,contracts){
 if(!signal)return {status:'NO_SIGNAL'};
 const choices=[];
 for(const c of contracts){
  if(c.side!==signal.side||!Number.isFinite(c.strike)||(c.side==='CE'?c.strike<=signal.spot:c.strike>=signal.spot))continue;
  const rows=c.rows.slice().sort((a,b)=>Date.parse(a[0])-Date.parse(b[0]));
  const prev=rows.find(x=>Date.parse(x[0])+300000===signal.signalAt);
  if(!prev||!(prev[4]>=3&&prev[4]<=30&&prev[5]>0))continue;
  choices.push({...c,rows,reference:prev[4],volume:prev[5]});
 }
 choices.sort((a,b)=>Number(b.reference>=10&&b.reference<=20)-Number(a.reference>=10&&a.reference<=20)||Math.abs(a.strike-signal.spot)-Math.abs(b.strike-signal.spot)||b.volume-a.volume);
 const c=choices[0];if(!c)return {status:'NO_ELIGIBLE_CONTRACT',signal};
 const rows=c.rows.filter(x=>Date.parse(x[0])>=signal.signalAt&&minute(Date.parse(x[0]))<920);
 if(!rows.length||Date.parse(rows[0][0])!==signal.signalAt||!(rows[0][1]>0&&rows[0][5]>0))return {status:'MISSING_ENTRY_BAR',signal};
 // Conservative illustrative 1% slippage, next bar open. Same-bar stop and target: stop first.
 const entry=round(rows[0][1]*1.01);
 if(entry<3||entry>30)return {status:'ENTRY_OUTSIDE_RANGE',signal,entry};
 const stop=round(entry*.7),risk=entry-stop,target1=round(entry+risk),target2=round(entry+2*risk);
 let t1=false;
 for(let i=0;i<rows.length;i++){
  const x=rows[i],time=Date.parse(x[0]);
  if(time!==signal.signalAt+i*300000||!(x[5]>0))return {status:'UNVERIFIED_GAP',signal,strike:c.strike,entry};
  const base={signal,strike:c.strike,contract:c.key,entry,stop,target1,target2,assumedSlippagePct:1,t1};
  if(x[3]<=stop)return {...base,status:'STOP',exit:round(Math.min(stop,x[1])*.99),grossPoints:round(Math.min(stop,x[1])*.99-entry)};
  if(x[2]>=target1)t1=true;
  if(x[2]>=target2)return {...base,t1,status:'T2',exit:round(target2*.99),grossPoints:round(target2*.99-entry)};
  if(minute(time)===915)return {...base,t1,status:'TIME_EXIT',exit:round(x[4]*.99),grossPoints:round(x[4]*.99-entry)};
 }
 return {status:'UNVERIFIED_GAP',signal,strike:c.strike,entry};
}
