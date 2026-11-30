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
