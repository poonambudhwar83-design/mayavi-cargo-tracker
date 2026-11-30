// Experimental confirmation layer only. Wilder (14); thresholds are test hypotheses.
export const PRECISION_VERSION='BOOK_RESEARCH_V1';
const valid=x=>x!==null&&x!==undefined&&x!==''&&Number.isFinite(Number(x));
const round=x=>Number.isFinite(x)?Math.round(x*100)/100:null;
export function wilderTrend(rows=[],period=14){
 if(rows.length<2*period||!rows.every(c=>Array.isArray(c)&&c.slice(1,5).length===4&&c.slice(1,5).every(valid)))return null;
 const bars=rows.map(c=>c.slice(1,5).map(Number));
 let tr=0,plus=0,minus=0,adx=null;const dx=[],atrSeries=[];
 for(let i=1;i<bars.length;i++){
  const [o,h,l,c]=bars[i],prev=bars[i-1],up=h-prev[1],down=prev[2]-l;
  const t=Math.max(h-l,Math.abs(h-prev[3]),Math.abs(l-prev[3]));
  const p=up>down&&up>0?up:0,m=down>up&&down>0?down:0;
  if(i<=period){tr+=t;plus+=p;minus+=m;}else{tr=tr-tr/period+t;plus=plus-plus/period+p;minus=minus-minus/period+m;}
  if(i<period)continue;
  const pd=tr>0?100*plus/tr:0,md=tr>0?100*minus/tr:0;
  const value=pd+md>0?100*Math.abs(pd-md)/(pd+md):0;
  dx.push(value);atrSeries.push(tr/period);
  if(dx.length===period)adx=dx.reduce((s,v)=>s+v,0)/period;
  else if(dx.length>period)adx=(adx*(period-1)+value)/period;
 }
 const pd=tr>0?100*plus/tr:0,md=tr>0?100*minus/tr:0;
 const sample=atrSeries.slice(-21,-1).sort((a,b)=>a-b),median=sample.length===20?(sample[9]+sample[10])/2:null;
 return {adx:round(adx),plusDI:round(pd),minusDI:round(md),atr14:round(tr/period),atrRatio:median>0?round(tr/period/median):null};
}
export function precisionResearch({rows=[],signal={},scores={},leg={},fresh=false,aligned=false}={}){
 const metrics=wilderTrend(rows),side=String(signal.side||'WAIT').toUpperCase(),candidate=['CE','PE'].includes(side),sign=side==='CE'?1:side==='PE'?-1:0;
 const margin=valid(scores.ce)&&valid(scores.pe)?(Number(scores.ce)-Number(scores.pe))*sign:null;
 const spread=valid(leg.ask)&&valid(leg.bid)&&Number(leg.ask)>=Number(leg.bid)&&Number(leg.bid)>0?(Number(leg.ask)-Number(leg.bid))/Number(leg.ask):null;
 const gates=[
  {label:'Base strategy confirmed (no extra entries)',ok:candidate},
  {label:'Fresh closed candle and aligned live spot',ok:fresh&&aligned},
  {label:'ADX14 at least 20',ok:metrics?.adx!=null&&metrics.adx>=20},
  {label:'Directional DI lead at least 5',ok:metrics!==null&&sign*(metrics.plusDI-metrics.minusDI)>=5},
  {label:'ATR14 relative to previous 20 values within 0.6–2.0',ok:metrics?.atrRatio!=null&&metrics.atrRatio>=0.6&&metrics.atrRatio<=2},
  {label:'Directional score lead at least 15 points',ok:margin!==null&&margin>=15},
  {label:'Executable bid/ask spread at most 1%',ok:spread!==null&&spread<=0.01}
 ];
 return {version:PRECISION_VERSION,paperOnly:true,side:candidate?side:'WAIT',decision:gates.every(g=>g.ok)?'RESEARCH PASS':'WAIT',metrics,scoreMargin:margin,spreadPct:spread===null?null:round(spread*100),gates,blocked:gates.filter(g=>!g.ok).map(g=>g.label),note:'Experimental confirmation only. Existing Mayavi and Sunil trade decisions unchanged. No accuracy claim.'};
}

// Grimes (price acceptance / failed breakouts) and Murphy (volume confirmation)
// inspired hypotheses, not author-specified numerical rules or proven accuracy.
export function precisionResearchV2(input={}){
 const base=precisionResearch(input),{rows=[],sessionRows=[],futures={}}=input;
 const sign=base.side==='CE'?1:base.side==='PE'?-1:0;
 const recent=sessionRows.slice(-7),last=recent.at(-1),prev=recent.at(-2),prior=recent.slice(0,-2);
 const contiguous=recent.length===7&&recent.every((c,i)=>c.slice(1,5).every(valid)&&(!i||Date.parse(c[0])-Date.parse(recent[i-1][0])===300000));
 const level=contiguous&&sign?sign===1?Math.max(...prior.map(c=>Number(c[2]))):Math.min(...prior.map(c=>Number(c[3]))):null;
 const range=last?Number(last[2])-Number(last[3]):0,atr=base.metrics?.atr14;
 const body=range>0?sign*(Number(last[4])-Number(last[1]))/range:null;
 const closePosition=range>0?(sign===1?Number(last[4])-Number(last[3]):Number(last[2])-Number(last[4]))/range:null;
 const accepted=level!==null&&atr>0&&sign*(Number(prev[4])-level)>=0.05*atr&&sign*(Number(last[4])-level)>=0.05*atr;
 const direction=sign===1?'BULLISH':sign===-1?'BEARISH':null;
 const gates=[...base.gates,
  {label:'Two consecutive closes beyond prior five-candle range (price acceptance)',ok:Boolean(accepted)},
  {label:'Directional candle body at least 35% and close in outer 30% of range',ok:Boolean(sign&&body>=0.35&&closePosition>=0.7)},
  {label:'Fresh futures VWAP direction and volume ratio at least 1.2',ok:Boolean(direction&&futures.available&&futures.fresh&&futures.direction===direction&&valid(futures.volumeRatio)&&Number(futures.volumeRatio)>=1.2)}
 ];
 return {...base,version:'BOOK_RESEARCH_V2',decision:gates.every(g=>g.ok)?'RESEARCH PASS':'WAIT',gates,blocked:gates.filter(g=>!g.ok).map(g=>g.label),acceptance:{level,bodyRatio:round(body??NaN),closePosition:round(closePosition??NaN),volumeRatio:futures.volumeRatio??null},note:'Experimental V2 filter on confirmed Mayavi entries; no independent entries, no accuracy claim.'};
}

// Elder impulse and Kaufman efficiency inspired additions; not author-calibrated intraday thresholds.
function sessionThirty(rows=[]){
 const groups=new Map();
 for(const c of rows){if(!Array.isArray(c)||c.length<5||!c.slice(1,5).every(x=>x!=null&&Number.isFinite(Number(x))))continue;const t=Date.parse(c[0]);if(!Number.isFinite(t))continue;const d=new Date(t+19800000),m=d.getUTCHours()*60+d.getUTCMinutes();if(m<555||m>=930||(m-555)%5!==0)continue;const offset=(m-555)%30,k=t-offset*60000;if(!groups.has(k))groups.set(k,new Map());groups.get(k).set(t,Number(c[4]));}
 return [...groups.entries()].sort((a,b)=>a[0]-b[0]).filter(([k,g])=>g.size===6&&Array.from({length:6},(_,i)=>k+i*300000).every(t=>g.has(t))).map(([k,g])=>({start:k,close:g.get(k+1500000)}));
}
function emaSeries(values,n){const out=Array(values.length).fill(null);if(values.length<n)return out;let e=values.slice(0,n).reduce((a,b)=>a+b,0)/n;out[n-1]=e;for(let i=n;i<values.length;i++){e+=(values[i]-e)*2/(n+1);out[i]=e;}return out;}
export function impulseThirty(rows=[]){
 const bars=sessionThirty(rows),closes=bars.map(b=>b.close);if(closes.length<35)return null;
 const e13=emaSeries(closes,13),e12=emaSeries(closes,12),e26=emaSeries(closes,26),macd=closes.map((_,i)=>e26[i]===null?null:e12[i]-e26[i]).filter(x=>x!==null),signal=emaSeries(macd,9);
 if(signal.at(-2)==null)return null;
 const emaSlope=e13.at(-1)-e13.at(-2),histSlope=(macd.at(-1)-signal.at(-1))-(macd.at(-2)-signal.at(-2));
 return {color:emaSlope>0&&histSlope>0?'GREEN':emaSlope<0&&histSlope<0?'RED':'BLUE',emaSlope,histSlope,completedAt:new Date(bars.at(-1).start+1800000).toISOString(),bars:bars.length};
}
export function directionalEfficiency(rows=[],period=6){
 const a=rows.slice(-(period+1));if(a.length!==period+1||!a.every((c,i)=>Array.isArray(c)&&c[4]!=null&&Number.isFinite(Number(c[4]))&&Number.isFinite(Date.parse(c[0]))&&(!i||Date.parse(c[0])-Date.parse(a[i-1][0])===300000)))return null;
 const closes=a.map(c=>Number(c[4])),net=closes.at(-1)-closes[0],path=closes.slice(1).reduce((s,c,i)=>s+Math.abs(c-closes[i]),0);return {ratio:path>0?Math.abs(net)/path:0,signed:path>0?net/path:0,period};
}
export function precisionResearchV3(input={}){
 const base=precisionResearchV2(input),sign=base.side==='CE'?1:base.side==='PE'?-1:0;
 const impulse=impulseThirty(input.rows),efficiency=directionalEfficiency(input.sessionRows),last=input.sessionRows?.at(-1),lastClosed=last?Date.parse(last[0])+300000:NaN,impulseAge=lastClosed-Date.parse(impulse?.completedAt||'');
 const gates=[...base.gates,
 {label:'Elder-inspired 30-minute impulse: current completed bar not opposite direction',ok:Boolean(sign&&impulse&&impulseAge>=0&&impulseAge<1800000&&(sign===1?impulse.color!=='RED':impulse.color!=='GREEN'))},
 {label:'Kaufman directional efficiency, six 5-minute changes: at least 0.40 in trade direction',ok:Boolean(sign&&efficiency&&sign*efficiency.signed>=0.4)}];
 return {...base,version:'BOOK_RESEARCH_V3',decision:gates.every(g=>g.ok)?'RESEARCH PASS':'WAIT',gates,blocked:gates.filter(g=>!g.ok).map(g=>g.label),impulse,efficiency,note:'Experimental Books V3: original Mayavi entries and exits unchanged. Higher timeframe opposite impulse veto and directional noise filter. Thresholds are research assumptions; no accuracy claim.'};
}
