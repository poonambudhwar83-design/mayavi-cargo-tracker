'use client';
import {momentumOrder} from '../lib/stocksMomentum.mjs';
import { expiryLabel } from '../lib/stockExpiries.mjs';
import {useEffect,useState} from 'react';
import BooksStrategy from './BooksStrategy.js';
import StockTradeResults from './StockTradeResults.js';
import { activeStockMarkets as MARKETS } from '../lib/stocksMarkets.mjs';
import { buyPlan, sessionDay, indices as earlyIndices } from '../lib/earlyBuy.mjs';
import { hasLiveScoreData } from '../lib/stocksScoreDisplay.mjs';
const fmt=(x,d=2)=>x===null||x===undefined||!Number.isFinite(Number(x))?'—':Number(x).toLocaleString('en-IN',{maximumFractionDigits:d});
const time=x=>x?new Date(x).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'—';
const box={border:'1px solid #cbd5e1',borderRadius:12,padding:14,background:'#fff',minWidth:0};
const btn={border:'1px solid #b8c7db',borderRadius:8,background:'#fff',padding:'9px 12px',fontWeight:700,cursor:'pointer'};
function CandleChart({candles=[]}){const a=candles.slice(-60);if(!a.length)return <p>No candle data</p>;const hi=Math.max(...a.map(c=>c[2])),lo=Math.min(...a.map(c=>c[3])),span=hi-lo||1;const y=v=>20+(hi-v)/span*190;const w=680/a.length;return <svg viewBox="0 0 760 245" role="img" aria-label="Five-minute OHLC candle chart" style={{width:'100%',maxHeight:320,display:'block'}}>{[0,1,2,3,4].map(i=><g key={i}><line x1="0" x2="690" y1={20+i*47.5} y2={20+i*47.5} stroke="#e2e8f0"/><text x="700" y={24+i*47.5} fontSize="11" fill="#334155">{fmt(hi-i*span/4,0)}</text></g>)}{a.map((c,i)=>{const x=8+w*i+w/2,col=c[4]>=c[1]?'#15803d':'#dc2626';return <g key={c[0]}><line x1={x} x2={x} y1={y(c[2])} y2={y(c[3])} stroke={col}/><rect x={x-w*.32} y={Math.min(y(c[1]),y(c[4]))} width={Math.max(1,w*.64)} height={Math.max(1,Math.abs(y(c[1])-y(c[4])))} fill={col}/>{i%Math.max(1,Math.ceil(a.length/5))===0&&<text x={x} y="231" fontSize="10" fill="#475569">{new Date(c[0]).toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit'})}</text>}</g>})}</svg>}
let clientCooldownUntil=0;
const rateLimited=d=>/HTTP 429|rate limit|cooling down/i.test(d?.error||'');

const COMMODITIES=['GOLD','SILVER','CRUDEOIL','NATURALGAS'];
const RETIRED=['ITC','RELIANCE','HDFCBANK','BEL','HCLTECH'];
const marketLabel=k=>({NIFTY:'NIFTY 50',BANKNIFTY:'BANK NIFTY',SENSEX:'SENSEX',MIDCPNIFTY:'MIDCAP NIFTY',ITC:'ITC',BEL:'BEL',HCLTECH:'HCLTECH',RELIANCE:'RELIANCE',HDFCBANK:'HDFC BANK'})[k]||k;
function ScorePoints({weighted}){if(!weighted)return null;return <div style={{margin:'10px 0',padding:8,border:'1px solid #cbd5e1',borderRadius:8}}><strong>Setup diagnostics</strong><p style={{margin:'4px 0',fontSize:13}}>Score band: {weighted.tier} · Data available: {weighted.availablePoints}/100 points</p><details><summary style={{cursor:'pointer',fontWeight:700}}>Show indicator scores</summary><p>CALL {weighted.scores.ce}/100 · PUT {weighted.scores.pe}/100</p><table style={{width:'100%',fontSize:12,textAlign:'left',borderCollapse:'collapse'}}><thead><tr><th>Indicator</th><th>Max</th><th>CE</th><th>PE</th></tr></thead><tbody>{weighted.breakdown.map(x=><tr key={x.label}><td style={{padding:'5px 0'}}>{x.label}</td><td>{fmt(x.max,2)}</td><td>{x.available?fmt(x.ce,2):'—'}</td><td>{x.available?fmt(x.pe,2):'—'}</td></tr>)}</tbody></table><strong>Mandatory checks</strong>{weighted.gates.map(x=><div key={x.label} style={{fontSize:12,color:x.ok?'#166534':'#92400e'}}>{x.ok?'✓':'Pending'} {x.label}</div>)}</details><small>Thirteen indicators share the 100 points equally. Totals round down. A paper entry requires a score of 75 or higher and all mandatory checks.</small></div>}
function EntryExitPanel({d,p,ready,bid,exit}){const signal=d?.signal,plan=p||(ready?signal:null),side=plan?.side,price=v=>v==null?'—':'₹'+fmt(v);return <section aria-label="Entry and exit plan" style={{border:'1px solid #94a3b8',borderRadius:8,padding:10,margin:'10px 0',background:'#f8fafc'}}><h4 style={{margin:'0 0 8px'}}>ENTRY &amp; EXIT PLAN</h4><div style={{fontWeight:800,color:p?'#1d4ed8':ready?'#166534':'#92400e'}}>{p?'PAPER POSITION OPEN':ready?(side==='CE'?'CALL':'PUT')+' — PAPER SETUP':'ENTRY PENDING — NO BUY'}</div><table style={{width:'100%',fontSize:13,textAlign:'left',marginTop:6}}><tbody>{[['Contract',plan?plan.strike+' '+side:'—'],['Expiry',plan?(p?.expiry||d?.expiry):'—'],['Entry price',price(plan?.entry)],['Exit price 1 / Target 1',price(plan?.target1)],['Exit price 2 / Target 2',price(plan?.target)],['Stop-loss',price(plan?.stop)],['Current exit bid',p?price(bid):'—'],['Exit status',p?exit:ready?(d?.paperRecording?.reason||'Automatic ledger recording pending'):'No recorded position']].map(([label,value])=><tr key={label}><td style={{padding:'4px 0'}}>{label}</td><td style={{fontWeight:700}}>{value}</td></tr>)}</tbody></table>{plan?.technicalPlan?.ok&&<p style={{fontSize:12}}>{plan.technicalPlan.version} · Premium RSI {fmt(plan.technicalPlan.rsi)} · ATR {fmt(plan.technicalPlan.atr)} · Swing low {fmt(plan.technicalPlan.swingLow)} · T2 R:R {fmt(plan.technicalPlan.rr)} · Spot invalidation {fmt(plan.spotStop)}. {plan.technicalPlan.reason} {plan.technicalPlan.zone1&&<>T1 zone ₹{fmt(plan.technicalPlan.zone1.price)} ({plan.technicalPlan.zone1.labels.join(', ')}) · T2 zone ₹{fmt(plan.technicalPlan.zone2.price)} ({plan.technicalPlan.zone2.labels.join(', ')}) · Buffer ₹{fmt(plan.technicalPlan.buffer)} · Remaining {plan.technicalPlan.minutesLeft} min · Delta {fmt(plan.technicalPlan.delta)} · IV {fmt(plan.technicalPlan.iv)} · Theta {fmt(plan.technicalPlan.theta)} · Spot barrier {fmt(plan.technicalPlan.spotBarrier)}. Greeks are context, not a guaranteed forecast. </>}Automatic paper log tracks the active trailing stop.</p>}{!plan&&d?.weighted&&<p style={{fontSize:12,marginBottom:0}}>Score {d.weighted.score}/100. {d.weighted.score<75?'Score must reach 75. ':''}{d.weighted.gates.filter(x=>!x.ok).map(x=>x.label).join('; ')||'Awaiting fresh confirmed setup.'}</p>}<small>Paper only. Exit watch at {plan?.mode==='expiry'&&d?.symbol!=='NIFTY'?'3:00':'3:20'} PM IST; stop/target not guaranteed.</small></section>}
function FavorablePlan({d,clock}){const p=d?.conditionalPlan;if(!p)return null;const age=clock-Date.parse(d.asOf||''),qa=clock-Date.parse(p.quoteTime||''),ist=new Date(clock+19800000),mins=ist.getUTCHours()*60+ist.getUTCMinutes();if(clock<clientCooldownUntil||!d.inHours||!d.candleFresh||!Number.isFinite(age)||age< -10000||age>90000||mins>=910)return null;const priceReady=p.referencePrice>0&&Number.isFinite(qa)&&qa>=-10000&&qa<120000;const money=v=>priceReady&&v!=null?'₹'+fmt(v):'Pending';const quoteReady=Number.isFinite(qa)&&qa>=-10000&&qa<120000,watch=quoteReady?p.technicalPlan?.watchLevels:null,leg=d.atmQuote?.[p.side?.toLowerCase()],ask=quoteReady&&leg?.ask>0&&leg?.bid>0&&leg.ask>=leg.bid?leg.ask:null,watchMoney=v=>Number.isFinite(v)&&v>0?'₹'+fmt(v):'—';const expected=quoteReady?p.expectedPlan:null,expectedMoney=v=>Number.isFinite(v)&&v>0?'₹'+fmt(v):'Data unavailable';return <div style={{border:'1px solid #d97706',borderRadius:8,padding:8,marginTop:8,background:'#fffbeb'}}><strong>FAVORABLE WATCH — {p.strike} {p.side} · {p.score}/100</strong><div style={{fontSize:12,fontWeight:700,margin:'5px 0'}}>CONDITIONAL PAPER PLAN — NOT AN ENTRY</div><div style={{fontSize:12}}>Expiry {p.expiry}</div><div style={{margin:'8px 0',padding:8,border:'1px solid #d97706',borderRadius:6,overflowWrap:'anywhere'}}><strong>EXPECTED TARGETS — WATCH ONLY</strong><div style={{display:'grid',gap:6,marginTop:6}}>{[['Expected entry (current ask)',expectedMoney(expected?.entry??ask)],['Expected Target 1',expectedMoney(expected?.target1)],['Expected Target 2',expectedMoney(expected?.target2)],['Indicative stop-loss',expectedMoney(expected?.stop)]].map(([label,value])=><div key={label} style={{display:'flex',flexWrap:'wrap',justifyContent:'space-between',gap:4}}><span>{label}</span><strong style={{fontSize:14,whiteSpace:'nowrap'}}>{value}</strong></div>)}</div><small>{expected?(expected.source==='PREMIUM_RESISTANCE'?'Resistance-based watch levels':expected.source==='PREMIUM_ATR'?'Premium ATR scenarios':'Index ATR × option delta scenarios')+' — '+expected.note:'Missing fresh quote or valid volatility / resistance data. No numeric target can be calculated.'}</small></div><table style={{width:'100%',tableLayout:'fixed',fontSize:12,textAlign:'left',overflowWrap:'anywhere'}}><tbody>{[[p.referenceSource==='ASK'?'Entry reference (ask)':'Entry (unconfirmed)',money(p.referencePrice)],['Confirmed Target 1',money(p.target1)],['Confirmed Target 2',money(p.target2)],['Stop-loss',money(p.stop)],['Time exit if entered','3:20 PM IST']].map(([l,v])=><tr key={l}><td>{l}</td><td style={{fontWeight:700}}>{v}</td></tr>)}</tbody></table><div style={{borderTop:'1px solid #d97706',marginTop:6,paddingTop:6,fontSize:12,overflowWrap:'anywhere'}}><strong>WATCH LEVELS — NOT CONFIRMED</strong><div style={{display:'grid',gap:4,marginTop:6}}>{[['Current ask (not entry)',watchMoney(ask)],['Observed resistance 1',watchMoney(watch?.observedResistance1)],['Observed resistance 2',watchMoney(watch?.observedResistance2)],['Buffered exit level 1',watchMoney(watch?.bufferedLevel1)],['Buffered exit level 2',watchMoney(watch?.bufferedLevel2)],['Swing stop reference',watchMoney(watch?.structuralStop)],['Reward / risk',watch?[watch.rr1,watch.rr2].map(v=>Number.isFinite(v)?fmt(v)+'R':'Unavailable').join(' / '):'Unavailable'],['ATR projection 1 (+1 ATR)',watchMoney(watch?.atrProjection1)],['ATR projection 2 (+2 ATR)',watchMoney(watch?.atrProjection2)]].map(([l,v])=><div key={l} style={{display:'flex',flexWrap:'wrap',justifyContent:'space-between',gap:4,borderBottom:'1px solid #fde68a'}}><span>{l}</span><strong style={{whiteSpace:'nowrap'}}>{v==='—'?'Unavailable':v}</strong></div>)}</div><small>{watch?'ATR projections are hypothetical volatility scenarios, not resistance-based targets or trade signals. Observed levels do not override entry gates.':'Fresh option candles or valid structure unavailable; no technical price projection.'}</small></div><div style={{fontSize:12,marginTop:5}}>Pending: {p.pending.join('; ')||'Recheck current quote and entry conditions'}</div><small>{priceReady?(p.referenceSource==='ASK'?'Conditional levels; recheck on confirmation.':'Last traded price only — indicative paper levels, not an executable buy price.'):'Technical premium levels or fresh liquid ask unavailable; no premium plan yet.'} No position or exit alert until a confirmed paper entry is recorded.</small></div>}
function MarketOutlook({d,clock,error}){const o=d?.outlook;if(!o)return <div style={{fontSize:12,color:'#64748b',margin:'8px 0'}}>Market outlook: awaiting data</div>;const age=clock-Date.parse(d.asOf||''),live=o.mode==='INTRADAY'&&d.inHours&&d.candleFresh&&!error&&age>=-10000&&age<=90000&&clock>=clientCooldownUntil;const label=live?o.direction:o.mode==='HISTORICAL'?'PREVIOUS / LAST SESSION: '+o.bias:'STALE — '+o.bias;const color=/BULLISH/.test(label)?'#166534':/BEARISH/.test(label)?'#b91c1c':'#92400e';return <section aria-label="Market direction outlook" style={{margin:'8px 0',padding:8,border:'1px solid #cbd5e1',borderRadius:8,background:'#f8fafc'}}><strong style={{fontSize:13}}>MARKET OUTLOOK</strong><div style={{fontWeight:800,color,marginTop:4}}>{label}</div><small>{o.sessionDate||'—'} · Bullish {o.bull}/{o.available} · Bearish {o.bear}/{o.available}</small>{live&&<><div style={{fontSize:12}}>Opening gap {o.gapPct==null?'—':fmt(o.gapPct,2)+'%'} · OR high {fmt(o.openingHigh)} / low {fmt(o.openingLow)}</div>{o.reversal&&<div style={{color:'#b91c1c',fontWeight:700,fontSize:12}}>Opening-range breakout reversal observed</div>}</>}<details style={{fontSize:12,marginTop:4}}><summary>Trend factors</summary>{o.factors?.map(x=><div key={x.label}>{x.label}: {x.bias}</div>)}<small>{o.note}</small></details>{!live&&<small>Historical bias, not today's confirmed direction.</small>}</section>}
function OptionWatchPair({row,sunil=false,clock}){
 const d=row?.d,w=d?.expectedWatch,pair=sunil?w?.sunil:w?.base;
 const fresh=Boolean(row?.valid&&!row?.entry?.error&&clock>=clientCooldownUntil&&row.age>=-10000&&row.age<=90000);
 const expiry=w?.expiry;
 const label=fresh?(sunil&&!pair?.openingVerified?'Provisional watch — opening pair pending':'Current watch snapshot'):'Last available / historical watch';
 return <div style={{margin:'10px 0',padding:8,border:'1px solid #cbd5e1',borderRadius:8}}><div style={{fontSize:12,fontWeight:700}}>EXPECTED STRIKES — WATCH ONLY</div><div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8,marginTop:6}}>{['ce','pe'].map(key=>{const leg=pair?.[key];return <div key={key} style={{border:'1px solid #e2e8f0',borderRadius:6,padding:6}}><strong style={{color:key==='ce'?'#166534':'#b91c1c'}}>{key==='ce'?'CALL':'PUT'}</strong><div style={{fontSize:17,fontWeight:800}}>{leg?fmt(leg.strike,0)+' '+key.toUpperCase():'—'}</div><small>Last premium {(leg?.ltp??null)!=null?'₹'+fmt(leg.ltp):'—'}</small></div>})}</div><small>{pair?label:'Watch contracts unavailable'} · Expiry {pair&&expiry?expiry:'—'}{d?.asOf?' · '+time(d.asOf)+' IST':''}. {sunil?'Opening ATM reference; final ATM/ITM selection after premium confirmation.':'Final selection requires Mayavi and Books filters.'} Not an entry price.</small></div>;
}
function BooksAutomaticSetups({rows,clock}){
 const local=new Date(clock+19800000),minute=local.getUTCHours()*60+local.getUTCMinutes(),marketOpen=![0,6].includes(local.getUTCDay())&&minute>=555&&minute<930;
 const money=v=>v==null?'—':'₹'+fmt(v);
 return <section aria-label="Books automatic option selection" style={{...box,marginBottom:12}}><h3 style={{margin:'0 0 8px'}}>BOOKS STRATEGY — AUTOMATIC CALL / PUT SELECTION</h3><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(220px,1fr))',gap:10}}>{MARKETS.map(k=>{
 const x=rows.find(r=>r.k===k),d=x?.d,p=d?.precision,w=d?.weighted,signal=d?.signal;
 const fresh=Boolean(marketOpen&&x?.valid&&!x?.entry?.error&&x.age>=-10000&&x.age<=90000&&clock>=clientCooldownUntil);
 const ready=Boolean(fresh&&minute<910&&x?.ready&&w?.score>=75&&w?.gates?.length&&w.gates.every(g=>g.ok)&&p?.decision==='RESEARCH PASS'&&p.side===signal?.side&&['CE','PE'].includes(signal?.side)&&[signal.entry,signal.stop,signal.target1,signal.target].every(v=>v!=null&&Number.isFinite(Number(v)))&&Number(signal.stop)<Number(signal.entry)&&Number(signal.entry)<Number(signal.target1)&&Number(signal.target1)<Number(signal.target));
 const plan=ready?x.p:null,side=plan?.side,tone=side==='CE'?'#166534':side==='PE'?'#b91c1c':'#92400e';
 const baseWatch=!ready&&fresh&&minute<910&&x?.ready&&['CE','PE'].includes(signal?.side)&&[signal.entry,signal.stop,signal.target1,signal.target].every(v=>v!=null&&Number.isFinite(Number(v)))&&Number(signal.stop)<Number(signal.entry)&&Number(signal.entry)<Number(signal.target1)&&Number(signal.target1)<Number(signal.target)?signal:null;
 const conditional=!ready&&fresh&&minute<910&&!baseWatch&&d?.conditionalPlan;
 const favored=fresh&&Math.max(w?.scores?.ce??0,w?.scores?.pe??0)>=75;
 return <article key={k} style={{...box,padding:10,borderColor:ready?tone:'#cbd5e1'}}><h4 style={{margin:'0 0 6px'}}>{marketLabel(k)}</h4><strong style={{display:'block',fontSize:17,color:tone}}>{ready?(side==='CE'?'CALL ':'PUT ')+plan.strike+' '+side:'WAIT / NO CONFIRMED ENTRY'}</strong><OptionWatchPair row={x} clock={clock}/><div style={{fontSize:12,fontWeight:700,marginTop:8}}>{ready?'BOOKS CONFIRMED PAPER PLAN':baseWatch?'MAYAVI PLAN — BOOKS WATCH ONLY':'BOOKS CONFIRMATION PENDING'}</div>{(plan||baseWatch)?<table style={{width:'100%',fontSize:13,textAlign:'left'}}><tbody>{[['Strike',(plan||baseWatch).strike+' '+(plan||baseWatch).side],['Expiry',d.expiry],['Entry',money((plan||baseWatch).entry)],['Target 1',money((plan||baseWatch).target1)],['Target 2',money((plan||baseWatch).target)],['Stop-loss',money((plan||baseWatch).stop)]].map(([label,value])=><tr key={label}><td>{label}</td><td style={{fontWeight:700,textAlign:'right'}}>{value}</td></tr>)}</tbody></table>:conditional?<FavorablePlan d={d} clock={clock}/>:<p style={{fontSize:12,color:'#92400e'}}>{favored?'Favorable score, but verified premium/technical plan or a mandatory entry check is missing. Entry and targets unavailable.':'No eligible technical trade plan. Watch strikes and expiry are shown above; entry, targets and stop are not confirmed.'}</p>}<p style={{fontSize:12,margin:'8px 0'}}>{ready?'Books confirmation passed — paper setup only.':!marketOpen?'Market closed — watch only.':!fresh?'Awaiting fresh data.':p?.blocked?.length?p.blocked[0]:'Waiting for original and Books confirmation.'}</p><details style={{fontSize:12}}><summary>Books confirmation details</summary><div>ADX {fresh?fmt(p?.metrics?.adx):'—'} · +DI {fresh?fmt(p?.metrics?.plusDI):'—'} · −DI {fresh?fmt(p?.metrics?.minusDI):'—'}</div>{fresh&&p?.gates?.map(g=><div key={g.label}>{g.ok?'PASS':'WAIT'} — {g.label}</div>)}</details></article>})}</div><small>Books applies additional confirmation filters to the unchanged Mayavi Original score and inherits its entry and exit levels. Conditional targets and original plans are labeled watch only until Books passes; no separate paper entry or broker orders. Scores are not probabilities.</small></section>;
}
// Display-only watch levels. Never submit a momentum watch to the Early Entry ledger.
function momentumPreview(data,side,clock){
 const leg=data.atmQuote[side],signal=data.signal;
 if(signal?.side===side.toUpperCase()&&signal.key===leg.key&&signal.strike===data.atmQuote.strike&&
    signal.stop>0&&signal.stop<signal.entry&&signal.entry<signal.target1&&signal.target1<signal.target)
   return {ltp:leg.quoteLtp,entry:signal.entry,stop:signal.stop,target1:signal.target1,target2:signal.target,source:'Confirmed paper setup'};
 const order=momentumOrder(leg,clock);
 if(!order)return {ltp:leg.quoteLtp,pending:'Waiting for a valid bid and ask'};
 // Keep the existing momentum target as T2 and mark one risk unit as T1.
 const target1=Math.round((2*order.entry-order.stop)*20)/20;
 if(!(order.entry<target1&&target1<order.target))return {ltp:leg.quoteLtp,pending:'Waiting for valid levels'};
 return {ltp:leg.quoteLtp,entry:order.entry,stop:order.stop,target1,target2:order.target,
   source:'Watch only · 1R / 1.5R · not recorded'};
}

function IndexScoreDisplay({data,clock,error}){
 const weighted=data?.weighted;
 const scores=weighted?.scores;
 const available=weighted?.availablePoints>0&&[scores?.ce,scores?.pe]
  .every(score=>Number.isFinite(score)&&score>=0&&score<=100);
 const fresh=!error&&clock>=clientCooldownUntil&&hasLiveScoreData(data,clock);
 const live=available&&fresh;
 const direction=!available||scores.ce===scores.pe?'Neutral':scores.ce>scores.pe?'Bullish':'Bearish';
 const directionColor=direction==='Bullish'?'#166534':direction==='Bearish'?'#b91c1c':'#475569';
 const ist=new Date(clock+19800000);
 const early=fresh&&ist.getUTCHours()*60+ist.getUTCMinutes()<910&&data.expiry>sessionDay(clock)&&
   data.earlyWatch?.strike===data.atmQuote.strike?data.earlyWatch:null;
 return <div aria-label="Mayavi CALL and PUT scores" style={{margin:'8px 0',fontSize:13}}>
  {available&&<strong style={{color:directionColor}}>Score direction · {direction}</strong>}
  <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8,margin:'6px 0'}}>
   {[['ce','CALL','#166534'],['pe','PUT','#b91c1c']].map(([side,label,color])=>{
    const score=available?scores[side]:null;
    const candidate=live?buyPlan(data,side,live,clock):null;
    const momentum=early?.side===side.toUpperCase();
    const leg=data?.atmQuote?.[side];
    const record=data?.earlySync?.[side];
    const tracked=record?.plan?.key===leg?.key&&record?.plan?.side===side.toUpperCase()&&
      record.plan.strike===data?.atmQuote?.strike&&record.plan.expiry===data.expiry?record:null;
    const saved=tracked?.plan;
    const preview=momentum&&!saved&&!candidate?momentumPreview(data,side,clock):null;
    const plan=(momentum||candidate)&&saved?{...saved,ltp:leg.quoteLtp,target1:saved.t1,target2:saved.t2}:candidate||preview;
    const strike=momentum?early.strike:data?.expectedWatch?.base?.[side]?.strike;
    return <div key={side} style={{minWidth:0,overflowWrap:'anywhere',padding:8,border:'1px solid '+(momentum?color:'#cbd5e1'),borderRadius:8,background:momentum?(side==='ce'?'#f0fdf4':'#fff1f2'):'#fff'}}>
     {momentum&&<div style={{fontSize:12,fontWeight:800,color}}>EARLY MOMENTUM</div>}
     <strong style={{color}}>{label} {score===null?'—':score+'/100'}</strong>
     {score!==null&&<div role="meter" aria-label={label+' score'} aria-valuenow={score} aria-valuemin={0} aria-valuemax={100}
      style={{height:6,background:'#e2e8f0',borderRadius:4,margin:'5px 0'}}>
      <div style={{width:score+'%',height:'100%',background:color,borderRadius:4}}/>
     </div>}
     <div>Expected strike {strike?fmt(strike,0)+' '+side.toUpperCase():'—'}</div>
     <div style={{fontWeight:700,fontSize:12,marginTop:4,color:'#334155'}}>
      {data?.expiry&&!fresh?'Last expiry shown':'Expiry'} · {expiryLabel(data?.expiry)}
     </div>
     {plan&&<div style={{marginTop:6,lineHeight:1.5}}>
      <strong style={{color}}>{plan.pending?'WATCH · '+side.toUpperCase():tracked&&tracked.status!=='OPEN'?'PAPER CLOSED · '+tracked.status:preview?'PAPER PREVIEW':'EARLY ENTRY · PAPER'}</strong>
      {saved&&<div>BUY {saved.strike} {saved.side} · {tracked.status==='OPEN'?'Auto saved':'Recorded'}{tracked.hit_ms?' · T1 hit':''}</div>}
      {!preview&&!saved&&!plan.pending&&earlyIndices.includes(data.symbol)&&data.earlySync!=null&&<div style={{color:'#b91c1c'}}>Not saved · check paper journal</div>}
      <div>LTP ₹{fmt(plan.ltp)}</div>
      {plan.entry>0&&<strong>{saved?.fills?'Avg entry × '+saved.fills.length:'Entry (ask)'} ₹{fmt(plan.entry)}</strong>}
      {plan.pending?<div style={{color:'#92400e'}}>{plan.pending}</div>:<>
       <div style={{color:'#b91c1c'}}>SL ₹{fmt(plan.stop)}</div>
       <div style={{color:'#166534',fontWeight:700}}>T1 ₹{fmt(plan.target1)}{tracked?.hit_ms?' ✓':''}</div>
       <div style={{color:'#166534',fontWeight:700}}>T2 ₹{fmt(plan.target2)}{tracked?.status==='T2'?' ✓':''}</div>
       <small>{plan.source}</small>
      </>}
     </div>}
    </div>;
   })}
  </div>
  <div style={{color:live?'#166534':'#92400e',fontWeight:700}}>
   {live?'Live Groww scores':available?'Last available scores · live data unverified':'Scores unavailable · awaiting Groww data'}
  </div>
  {available&&<div>Indicator coverage {weighted.availablePoints}/100 points</div>}
  {live?<div>Groww ATM last trades · CALL {time(data.atmQuote.ce.quoteTime)} IST · PUT {time(data.atmQuote.pe.quoteTime)} IST<br/>
   Completed score candle · {time(data.scoreCandleClosedAt)} IST</div>
   :available&&<div>Score snapshot · {time(data.asOf)} IST</div>}
  <div style={{marginTop:6}}><strong>Early momentum</strong> · {early?
   <>{early.strike} {early.side} watch · {early.reason}<br/>
    Trigger {fmt(early.breakout)} · Invalidation {fmt(early.invalidation)}</>:
   fresh?data.earlyMomentumReason||'No setup detected':'Awaiting verified data'}</div>
 </div>;
}
function CompactIndexScores({rows,clock,onOpen}){
 return <section aria-label="Index and stock paper setup status" style={{...box,marginBottom:12}}>
  <h3 style={{margin:'0 0 8px'}}>INDIVIDUAL TRADE SETUPS — PAPER ONLY</h3>
  <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(220px,1fr))',gap:10}}>
   {MARKETS.map(k=>{
    const x=rows.find(row=>row.k===k),d=x?.d;
    const fresh=Boolean(x&&!x.entry?.error&&x.age>=-10000&&x.age<=90000&&
      d?.candleFresh&&d?.inHours&&clock>=clientCooldownUntil);
    const confirmed=fresh&&x?.ready;
    return <article key={k} style={{...box,padding:10}}>
     <h4 style={{margin:'0 0 6px'}}>{marketLabel(k)} · {fmt(d?.spot)}</h4>
     <div style={{padding:8,borderRadius:8,background:confirmed?'#ecfdf5':'#fffbeb',color:confirmed?'#166534':'#92400e'}}>
      <strong>{confirmed?'CONFIRMED PAPER SETUP':'WAIT / NO CONFIRMED ENTRY'}</strong>
      {!confirmed&&<div style={{fontSize:12}}>{fresh?(d.signal?.reason||'Confirmation pending'):x?.entry?.error||'Awaiting fresh market data'}</div>}
     </div>
     <MarketOutlook d={d} clock={clock} error={x?.entry?.error}/>
     <IndexScoreDisplay data={d} clock={clock} error={x?.entry?.error}/>
     <div style={{fontSize:12,color:'#475569'}}>Expiry {d?.expiry||'—'} · {d?.asOf?time(d.asOf)+' IST':'Awaiting fresh data'}</div>
     {x?.p&&<EntryExitPanel d={d} p={x.p} bid={x.bid} exit={x.exit}/>}
     <div style={{marginTop:8}}><button style={btn} onClick={()=>onOpen(k,x?.p?.expiry||d?.expiry||'')}>Open analysis</button></div>
    </article>;
   })}
  </div>
 </section>;
}
function ExpiryWatch({rows,clock,onRecord,onOpen}){const active=rows.filter(x=>x.d?.expiryPaper?.active&&x.age>=-10000&&x.age<=90000);const ist=new Date(clock+19800000),mins=ist.getUTCHours()*60+ist.getUTCMinutes();return <section style={{...box,marginBottom:12,borderColor:'#d97706'}} aria-label="Expiry day premium research"><h3 style={{margin:'0 0 6px'}}>EXPIRY DAY — ZERO-TO-HERO PAPER WATCH</h3><p style={{fontSize:13,margin:'0 0 8px'}}>Separate high-risk paper strategy. NIFTY ₹3–30 (preferred ₹10–20), other indices ₹3–10. NIFTY automatically records up to one paper lot per expiry; no actual orders. Entire premium can become zero. NIFTY time-exit watch at 3:20 PM IST.</p>{!active.length?<p>No fresh index expiry scan available. Activates only on actual expiry date returned by Groww.</p>:active.map(x=>{const d=x.d,e=d.expiryPaper,s=e.signal,age=s?clock-Date.parse(s.quoteTime):Infinity,ready=Boolean(s&&x.k==='NIFTY'&&e.recording?.status==='OPEN'&&x.valid&&clock>=clientCooldownUntil&&mins>=570&&mins<870&&age>=-10000&&age<30000&&e.gates.every(g=>g.ok));return <article key={x.k} style={{borderTop:'1px solid #cbd5e1',padding:'8px 0'}}><strong>{marketLabel(x.k)} · {e.expiry}</strong><p style={{fontSize:13}}>₹{x.k==='NIFTY'?'3–30':'3–10'} chain candidates: CALL {e.counts.ce} · PUT {e.counts.pe} (LTP filter only)</p>{ready?<><strong>HIGH-RISK PAPER SETUP · {s.score}/100</strong><EntryExitPanel d={d} p={{...e.recording,expiry:e.expiry,target:e.recording.target2}}/>{x.k==='NIFTY'?<p style={{fontSize:12}}>Server ledger: {e.recording?.status||e.recordingError||'Recording not verified; check Research tab'}</p>:<button style={btn} onClick={()=>onRecord(x.k,d,'expiry')}>Record expiry paper entry</button>}</>:<p style={{fontSize:13}}>{x.p&&x.k!=='NIFTY'?'Position already monitored for this index.':s?'Quote no longer eligible — WAIT':e.reason}</p>}{d.expiry!==e.expiry&&<button style={btn} onClick={()=>onOpen(x.k,e.expiry)}>Open today's expiry</button>}</article>})}<small>Premium is per unit, not per lot; verify lot size and total cost in broker. Polling is not tick-by-tick and may miss fast expiry moves.</small></section>}
function StrategyPerformanceTabs({symbol,snapshot,fresh,error,busy}){
 const [tab,setTab]=useState('ALL');
 const tabs=[['ALL','All recommendations'],['MAYAVI','Mayavi Strategy'],['BOOKS','Books Strategy']];
 return <section id="recommendation-log" style={{...box,margin:'12px 0'}}>
  <h2>PAPER RECOMMENDATION LOG</h2>
  <div role="tablist" style={{display:'flex',gap:8,flexWrap:'wrap'}}>
   {tabs.map(([id,label])=><button key={id} role="tab" aria-selected={tab===id} style={{...btn,background:tab===id?'#dbeafe':'#fff'}} onClick={()=>setTab(id)}>{label}</button>)}
  </div>
  {tab==='ALL'?<RecommendationHistory/>:tab==='MAYAVI'?<PaperPerformance/>:<BooksStrategy data={snapshot} symbol={symbol} fresh={fresh} error={error} busy={busy}/>}
 </section>;
}

function RecommendationHistory(){
 const [report,setReport]=useState(null),[error,setError]=useState('');
 useEffect(()=>{
  const controller=new AbortController();
  let busy=false;
  async function load(){
   if(busy||document.visibilityState==='hidden')return;
   busy=true;
   async function read(query){
    const response=await fetch('/api/stocks?'+query,{cache:'no-store',signal:controller.signal});
    const body=await response.json();
    if(!response.ok||!body.ok)throw Error('Recommendation log unavailable');
    return body;
   }
   try{
    const regular=await read('paperReport=1');
    if(!Array.isArray(regular.rows))throw Error('Incomplete recommendation log');
    const cutoff=new Date(Date.now()+19800000-29*86400000).toISOString().slice(0,10);
    const groups=[
     ['MAYAVI','Mayavi',regular.rows.filter(r=>r.cohort==='CONFIRMED'&&!COMMODITIES.includes(r.symbol))],
     ['ZERO','Mayavi Zero-to-Hero',regular.zeroRows??[]],
     ['BOOKS_ZERO','Books Zero-to-Hero',regular.booksZeroRows??[]]
    ];
    const rows=groups.flatMap(([strategy,strategyLabel,entries])=>entries.filter(r=>r.trade_day>=cutoff)
     .map(r=>({...r,strategy,strategyLabel})));
    rows.sort((a,b)=>Date.parse(b.opened_at)-Date.parse(a.opened_at));
    if(!controller.signal.aborted){
     setReport(rows);
     setError(regular.zeroAvailable===false||regular.booksZeroAvailable===false?'Some expiry recommendations are temporarily unavailable.':'');
    }
   }catch{
    if(!controller.signal.aborted)setError('Could not refresh recommendation history.');
   }finally{busy=false;}
  }
  void load();
  const timer=setInterval(load,15000);
  document.addEventListener('visibilitychange',load);
  return()=>{controller.abort();clearInterval(timer);document.removeEventListener('visibilitychange',load);};
 },[]);
 const mayavi=report?.filter(r=>r.strategy==='MAYAVI')??[];
 const t2Hit=r=>Boolean(r.target2_at)||r.status==='T2';
 const t2Miss=r=>!r.coverage_gap&&r.exit_price!=null&&['STOP','TIME_EXIT','TRAIL_EXIT','TECH_EXIT'].includes(r.status);
 const hits=mayavi.filter(t2Hit).length;
 const resolved=mayavi.filter(r=>t2Hit(r)||t2Miss(r)).length;
 return <>
  <p>Last 30 days · Recorded paper recommendations and observed target results</p>
  {report&&<p><strong>Mayavi</strong> · {mayavi.length} recommendations · T1 hit {mayavi.filter(r=>r.target1_at||t2Hit(r)).length} · T2 hit {hits} · T2 hit rate {resolved?fmt(100*hits/resolved,1)+'% ('+hits+'/'+resolved+' assessed)':'—'} · Pending or unverified {mayavi.length-resolved}</p>}
  {error&&<p role="status">{error}{report&&' Showing last available records.'}</p>}
  {report?<StockTradeResults rows={report} marketLabel={marketLabel}/>:!error&&<p>Loading recorded recommendations…</p>}
 </>;
}

export function PaperPerformance({commodity=false}){
const [records,setRecords]=useState([]),[err,setErr]=useState(''),[filter,setFilter]=useState(commodity?'TODAY':'ALL'),[kind,setKind]=useState('ALL'),[loading,setLoading]=useState(true);
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
useEffect(()=>{let active=true,running=false,controller;async function load(){if(running||document.visibilityState==='hidden')return;running=true;controller=new AbortController();try{const res=await fetch('/api/stocks?paperReport=1',{cache:'no-store',signal:controller.signal});const d=await res.json();if(!active)return;if(!res.ok||!d.ok||!Array.isArray(d.rows))throw Error(d.error||'Report unavailable');setRecords(d.rows);setErr('');}catch(e){if(active)setErr(e.message||'Report unavailable');}finally{running=false;if(active)setLoading(false);}}void load();const id=setInterval(load,30000);return()=>{active=false;clearInterval(id);controller?.abort();};},[]);
const cohortRows=records.filter(r=>COMMODITIES.includes(r.symbol)===commodity).filter(r=>(kind==='ALL'||(kind==='TECH_V3'?r.strategy_version==='TECH_V3':kind==='TECH_V2'?r.strategy_version==='TECH_V2':kind==='LEGACY'?!r.strategy_version:kind==='FAVORABLE'?r.score>=75&&r.score<85:kind==='STRONG'?r.score>=85:r.cohort===kind)));
const rows=cohortRows.filter(r=>filter==='ALL'||r.trade_day===today);
const count=fn=>rows.filter(fn).length;
const lot=r=>Number.isInteger(Number(r.lot_size))&&Number(r.lot_size)>0?Number(r.lot_size):null;
const cost=r=>lot(r)?Number(r.entry)*lot(r):null;
const pnl=r=>lot(r)&&['T2','STOP','TIME_EXIT','TRAIL_EXIT','TECH_EXIT'].includes(r.status)&&r.exit_price!=null?(Number(r.exit_price)-Number(r.entry))*lot(r):null;
const markPnl=r=>r.status==='EOD_MARK'&&lot(r)&&r.exit_price!=null?(Number(r.exit_price)-Number(r.entry))*lot(r):null;
const marks=rows.filter(r=>markPnl(r)!=null),markTotal=marks.reduce((s,r)=>s+markPnl(r),0);
const priced=rows.filter(r=>cost(r)!=null),closed=rows.filter(r=>pnl(r)!=null),wins=closed.filter(r=>pnl(r)>0).length,gross=closed.reduce((sum,r)=>sum+pnl(r),0),maxCapital=priced.length?Math.max(...priced.map(cost)):null,openCapital=priced.filter(r=>r.status==='OPEN').reduce((sum,r)=>sum+cost(r),0),sumCapital=priced.reduce((sum,r)=>sum+cost(r),0);const rupee=v=>v==null?'—':'₹'+fmt(v);
const pnlColor=v=>v==null||v===0?'#475569':v>0?'#166534':'#b91c1c';
const pnlBg=v=>v==null||v===0?'#f8fafc':v>0?'#dcfce7':'#fee2e2';
const signed=v=>v==null?'—':(v>0?'+':v<0?'−':'')+'₹'+fmt(Math.abs(v));
const summarize=(rs,fn)=>{const vals=rs.map(fn).filter(v=>v!=null&&Number.isFinite(v));const win=vals.filter(v=>v>0),lose=vals.filter(v=>v<0);return {n:vals.length,w:win.length,l:lose.length,flat:vals.length-win.length-lose.length,profit:vals.length?win.reduce((x,y)=>x+y,0):null,loss:vals.length?lose.reduce((x,y)=>x+y,0):null,net:vals.length?vals.reduce((x,y)=>x+y,0):null,rate:vals.length?100*win.length/vals.length:null};};
const todayRows=cohortRows.filter(r=>r.trade_day===today);
const todayObserved=summarize(todayRows,pnl),todayMarks=summarize(todayRows,markPnl);
const daily=[...new Set(cohortRows.map(r=>r.trade_day))].sort().reverse().map(date=>{const rs=cohortRows.filter(r=>r.trade_day===date);return {date,total:rs.length,observed:summarize(rs,pnl),marked:summarize(rs,markPnl),pending:rs.filter(r=>r.status==='OPEN'||r.status==='UNVERIFIED').length,gaps:rs.filter(r=>r.coverage_gap).length};});
const t1=count(r=>r.target1_at),t2=count(r=>r.target2_at),stops=count(r=>r.status==='STOP'),opened=count(r=>r.status==='OPEN'),unknown=count(r=>r.status==='UNVERIFIED'),timeExit=count(r=>r.status==='TIME_EXIT'),gaps=count(r=>r.coverage_gap);
return <section style={{...box,margin:'12px 0'}} aria-label="Automatic paper strategy performance"><h2 style={{margin:'0 0 8px'}}>{commodity?'COMMODITY PAPER TRADE PERFORMANCE LOG':'AUTOMATIC PAPER TRADE PERFORMANCE LOG'}</h2>{commodity?<p style={{fontSize:13,margin:'4px 0'}}>Separate commodity-only ledger. Entry and exit automation is disabled until MCX prices, session boundaries, expiry and contract multipliers are verified.</p>:<p style={{fontSize:13,margin:'4px 0'}}>Recorded paper entries and their target results.</p>}<div style={{display:'flex',gap:8,flexWrap:'wrap',margin:'8px 0'}}><select value={filter} onChange={e=>setFilter(e.target.value)} aria-label="Period"><option value="TODAY">Today</option><option value="ALL">Last 30 days</option></select><select value={kind} onChange={e=>setKind(e.target.value)} aria-label="Strategy cohort"><option value="ALL">All setups</option><option value="TECH_V3">Technical V3 only</option><option value="TECH_V2">Technical V2 only</option><option value="LEGACY">Legacy fixed-rule only</option><option value="FAVORABLE">Favorable 75–84</option><option value="STRONG">Strong 85+</option><option value="CONFIRMED">Confirmed</option><option value="CONDITIONAL_ASK">Conditional ask</option><option value="INDICATIVE_LTP">Indicative LTP</option></select></div>{err&&<p style={{color:'#92400e'}}>History refresh error: {err}. Showing last received report if available.</p>}{loading?<p>Loading paper trade history…</p>:<>{commodity?<><section style={{margin:'10px 0',border:'1px solid #cbd5e1',borderRadius:8,padding:10}} aria-label="Daily profit and loss priority"><h3 style={{margin:'0 0 8px'}}>TODAY — PROFIT / LOSS · {today}</h3><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(135px,1fr))',gap:8}}>{[['Gross profit',todayObserved.profit],['Gross loss',todayObserved.loss],['Net observed P/L',todayObserved.net],['Historical close P/L',todayMarks.net]].map(([label,v])=><div key={label} style={{border:'1px solid #cbd5e1',borderRadius:8,padding:10,background:pnlBg(v)}}><small>{label}</small><div style={{fontSize:24,fontWeight:850,color:pnlColor(v)}}>{signed(v)}</div></div>)}</div><p style={{margin:'8px 0',fontSize:13}}><b style={{color:'#166534'}}>Profit trades {todayObserved.w}</b> · <b style={{color:'#b91c1c'}}>Loss trades {todayObserved.l}</b> · Flat {todayObserved.flat} · Observed win rate {todayObserved.rate==null?'—':fmt(todayObserved.rate,1)+'%'} · Total setups {todayRows.length}</p><small>One lot each, gross before costs. Historical closing marks are separate, not verified strategy exits.</small></section><section style={{margin:'10px 0',border:'1px solid #cbd5e1',borderRadius:8,padding:10}} aria-label="Daily profit loss history"><h3 style={{margin:'0 0 8px'}}>DAILY PERFORMANCE — LAST 30 DAYS</h3><div style={{overflowX:'auto'}}><table style={{width:'100%',minWidth:850,fontSize:12,textAlign:'left',borderCollapse:'collapse'}}><thead><tr>{['Date','Trades','Profit / loss / flat','Win %','Gross profit','Gross loss','Net observed P/L','Historical close profit / loss trades','Historical close P/L','Pending / unverified','Gaps'].map(h=><th key={h} style={{padding:6}}>{h}</th>)}</tr></thead><tbody>{daily.map(d=><tr key={d.date} style={{borderTop:'1px solid #e2e8f0'}}><td style={{padding:6,whiteSpace:'nowrap'}}>{d.date}</td><td style={{padding:6}}>{d.total}</td><td style={{padding:6,whiteSpace:'nowrap'}}><b style={{color:'#166534'}}>{d.observed.w}</b> / <b style={{color:'#b91c1c'}}>{d.observed.l}</b> / {d.observed.flat}</td><td style={{padding:6}}>{d.observed.rate==null?'—':fmt(d.observed.rate,1)+'%'}</td>{[d.observed.profit,d.observed.loss,d.observed.net].map((v,i)=><td key={i} style={{padding:6,color:pnlColor(v),background:pnlBg(v),fontWeight:800,whiteSpace:'nowrap'}}>{signed(v)}</td>)}<td style={{padding:6}}><b style={{color:'#166534'}}>{d.marked.w}</b> / <b style={{color:'#b91c1c'}}>{d.marked.l}</b></td><td style={{padding:6,color:pnlColor(d.marked.net),background:pnlBg(d.marked.net),fontWeight:800,whiteSpace:'nowrap'}}>{signed(d.marked.net)}</td><td style={{padding:6}}>{d.pending}</td><td style={{padding:6}}>{d.gaps}</td></tr>)}</tbody></table></div>{!daily.length&&<small>No daily records for selected cohort.</small>}<small>Win % = profitable observed exits ÷ all priced observed exits. Unverified and historical marks are excluded.</small></section><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(115px,1fr))',gap:8}}>{[['Total assumed entries',rows.length],['T1 observed',t1],['T2 observed',t2],['Stop-loss observed',stops],['Trailing exit',count(r=>r.status==='TRAIL_EXIT')],['Technical exit',count(r=>r.status==='TECH_EXIT')],['Time exit',timeExit],['Historical close marks',count(r=>r.status==='EOD_MARK')],['Open',opened],['Unverified exit',unknown],['Coverage gaps',gaps]].map(([label,n])=><div key={label} style={{border:'1px solid #cbd5e1',borderRadius:8,padding:8}}><small>{label}</small><div style={{fontSize:23,fontWeight:800}}>{n}</div></div>)}</div><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(140px,1fr))',gap:8,marginTop:8}}>{[['Gross simulated P/L (1 lot each)',closed.length?rupee(gross):'—'],['Profitable observed exits',wins+' / '+closed.length],['Historical close P/L (separate)',marks.length?rupee(markTotal):'—'],['Max premium for a single lot',rupee(maxCapital)],['Open premium (known lots)',priced.length?rupee(openCapital):'—'],['Total premium used across trades',priced.length?rupee(sumCapital):'—'],['Lot size unavailable',rows.length-priced.length]].map(([label,value])=><div key={label} style={{border:'1px solid #cbd5e1',borderRadius:8,padding:8}}><small>{label}</small><div style={{fontSize:20,fontWeight:800}}>{value}</div></div>)}</div><p style={{fontSize:12}}>One lot per recorded setup. Gross P/L excludes brokerage, taxes, slippage and costs; missing or unverified exits are excluded, not assumed zero. Total premium is cumulative turnover, not simultaneous capital. Open premium omits unknown lot sizes.</p><p style={{fontSize:13}}>Observed target reach among all recorded setups: T1 {rows.length?fmt(100*t1/rows.length,1)+'%':'—'} · T2 {rows.length?fmt(100*t2/rows.length,1)+'%':'—'}. T2 includes T1; a later stop can also count in T1. Not a verified win rate.</p></>:<StockTradeResults rows={rows} marketLabel={marketLabel}/>}<details open={commodity||undefined}><summary>Detailed trade log</summary>{!commodity&&<p style={{fontSize:13}}>Selected period: {rows.length} paper trades · T1 {t1} · T2 {t2} · Stop {stops} · Open {opened} · Unverified {unknown} · Coverage gaps {gaps}. Observed P/L: {closed.length?signed(gross):'—'} · Historical close P/L (separate): {marks.length?signed(markTotal):'—'}</p>}<div style={{overflowX:'auto'}}><table style={{width:'100%',fontSize:12,textAlign:'left',borderCollapse:'collapse',minWidth:950}}><thead><tr>{['Time','Instrument / option','Expiry','Score','CALL /100','PUT /100','Entry basis','Entry','Lot size','Premium / lot','T1','T2','Original SL','Active SL','Strategy','T1 profit / lot','T2 profit / lot','SL risk / lot','T1 hit','T2 hit','Exit price','Observed P/L / lot','Historical close P/L / lot','Status / gap'].map(l=><th key={l} style={{padding:6}}>{l}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.id} style={{borderTop:'1px solid #e2e8f0'}}>{[time(r.opened_at),marketLabel(r.symbol)+' '+r.strike+' '+r.side,r.expiry,r.score,r.call_score==null?'—':r.call_score+'/100',r.put_score==null?'—':r.put_score+'/100',r.cohort,fmt(r.entry),lot(r)??'—',rupee(cost(r)),fmt(r.target1),fmt(r.target2),fmt(r.stop),fmt(r.active_stop??r.stop),r.strategy_version||'LEGACY',rupee(lot(r)?(Number(r.target1)-Number(r.entry))*lot(r):null),rupee(lot(r)?(Number(r.target2)-Number(r.entry))*lot(r):null),rupee(lot(r)?(Number(r.entry)-Number(r.stop))*lot(r):null),r.target1_at?time(r.target1_at):'—',r.target2_at?time(r.target2_at):'—',fmt(r.exit_price),signed(pnl(r)),signed(markPnl(r)),r.status+(r.coverage_gap?' · GAP':'')].map((v,i)=>{const amount=i===21?pnl(r):i===22?markPnl(r):null;const isPnl=i===21||i===22;return <td key={i} style={{padding:6,whiteSpace:'nowrap',...(isPnl?{color:pnlColor(amount),background:pnlBg(amount),fontWeight:800}: {})}}>{v}</td>})}</tr>)}</tbody></table></div>{!rows.length&&<p>No recorded setups for this selection yet.</p>}</details></>}{commodity?<small>Commodity rows only. No automatic entries, exits or P/L are generated while the MCX feed is unverified. Commodity hours differ from equity-market hours.</small>:<small>Saved in database. Intraday monitoring needs authenticated Stocks scans. Scheduled end-of-day paper close retries run 3:20–3:29 PM IST on weekdays, with missing exits marked unverified after close. Historical close marks (EOD_MARK) use the last completed 5-minute contract candle and are excluded from observed strategy wins and target-hit results. No overnight paper positions. Quotes can miss target or stop between polls; stale/absent outcomes remain unverified. Assumed entries, no costs, no verified fills. History starts after release, not retroactive.</small>}</section>
}
function ClearTradeList({rows,onOpen}){
 const open=rows.flatMap(({k,d,p})=>{
  const items=[];
  if(d?.paperRecording?.status==='OPEN'&&p)items.push({strategy:'Mayavi',position:p});
  const expiry=d?.expiryPaper?.recording;
  if(expiry?.status==='OPEN')items.push({strategy:'Zero-to-Hero',position:{...expiry,expiry:d.expiryPaper.expiry,target:expiry.target2}});
  const books=d?.booksExpiryPaper?.recording;
  if(books?.status==='OPEN')items.push({strategy:'Books Zero-to-Hero',position:{...books,expiry:d.booksExpiryPaper.expiry,target:books.target2}});
  return items.map(item=>({...item,symbol:k}));
 });
 return <section style={{...box,marginBottom:12}} aria-label="Recorded paper recommendations">
  <h2 style={{margin:'0 0 8px'}}>CONFIRMED & EXPIRY PAPER RECOMMENDATIONS</h2>
  {open.length?<ul>{open.map(({strategy,position:p,symbol})=><li key={symbol+'/'+strategy} style={{marginBottom:8}}>
   <strong>{marketLabel(symbol)} {p.strike} {p.side} · {strategy}</strong>
   <div>Expiry {p.expiry} · Entry ₹{fmt(p.entry)} · {p.target1!=null?'T1 ₹'+fmt(p.target1)+' · T2':'Target'} ₹{fmt(p.target)} · SL ₹{fmt(p.stop)}</div>
   <button style={btn} onClick={()=>onOpen(symbol,p.expiry)}>View analysis</button>
  </li>)}</ul>:<p>No open confirmed or expiry recommendations in this scan.</p>}
  <a href="#recommendation-log">View recorded recommendations and target results</a>
 </section>;
}

function EarlyTargets({rows,clock,refresh}){
 const [report,setReport]=useState(null);
 const [failed,setFailed]=useState(false);
 const day=sessionDay(clock);
 useEffect(()=>{
   let active=true,timer,controller;
   async function load(){
     controller=new AbortController();
     const timeout=setTimeout(()=>controller.abort(),15000);
     try{
       const res=await fetch('/api/stocks?earlyReport=1',{cache:'no-store',signal:controller.signal});
       if(!res.ok)throw Error();
       const body=await res.json();
       if(!body.ok||!Array.isArray(body.rows))throw Error();
       if(active){setReport(body);setFailed(false);}
     }catch{if(active)setFailed(true);}
     finally{clearTimeout(timeout);if(active)timer=setTimeout(load,30000);}
   }
   load();
   return()=>{active=false;controller?.abort();clearTimeout(timer);};
 },[day,refresh]);
 const records=new Map();
 // Show a new save immediately, then merge later journal marks without reopening exits.
 function add(r){
   if(!r?.plan||!earlyIndices.includes(r.symbol)||sessionDay(r.plan.opened)!==day)return;
   const id=r.symbol+'|'+r.plan.key+'|'+r.plan.opened;
   const prev=records.get(id);
   if(prev&&prev.status!=='OPEN'&&r.status==='OPEN')return;
   const plan=(prev?.plan.fills?.length||1)>(r.plan.fills?.length||1)?prev.plan:r.plan;
   records.set(id,{...prev,...r,plan,hit_ms:r.hit_ms||prev?.hit_ms});
 }
 if(report?.date===day)report.rows.forEach(add);
 for(const {k,d} of rows){
   for(const side of ['ce','pe']){
     const saved=d?.earlySync?.[side];
     if(saved?.plan)add({...saved,symbol:k});
   }
 }
 const all=[...records.values()].sort((a,b)=>b.plan.opened-a.plan.opened);
 const open=all.filter(r=>r.status==='OPEN');
 const closed=all.filter(r=>r.status!=='OPEN');
 const card=r=>{
   const p=r.plan;
   const state={OPEN:r.hit_ms?'T1 hit · T2 open':'Open',SL:r.hit_ms?'T1 hit · SL exit':'SL exit',T2:'T1 + T2 hit',EOD:'Time exit',UNVERIFIED:'Unverified close'}[r.status];
   return <article key={p.key+'-'+p.opened} style={{...box,padding:12,background:'#f8fafc'}}>
     <div style={{display:'flex',gap:6,flexWrap:'wrap',justifyContent:'space-between'}}>
       <strong>{marketLabel(r.symbol)} · BUY {p.strike} {p.side}</strong>
       <b style={{color:r.status==='SL'?'#b91c1c':'#1e40af'}}>{state}</b>
     </div>
     <div style={{fontSize:13,margin:'5px 0 10px'}}>Expiry {p.expiry} · {time(p.opened)} IST</div>
     <div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:6}}>
       {[[p.fills?'Avg entry':'Entry',p.entry,'#1e40af','#dbeafe'],['SL',p.stop,'#991b1b','#fee2e2'],
         ['T1'+(r.hit_ms?' ✓':''),p.t1,'#166534','#dcfce7'],['T2'+(r.status==='T2'?' ✓':''),p.t2,'#166534','#dcfce7']].map(([label,value,color,background])=>
          <div key={label} style={{padding:8,borderRadius:6,color,background,overflowWrap:'anywhere'}}>
            {label} <strong>₹{fmt(value)}</strong>
          </div>)}
     </div>
     {p.fills&&<div style={{marginTop:6}}>{p.fills.length} equal lots · {p.fills.map(f=>'₹'+fmt(f.price)).join(' + ')}</div>}
     <small>{p.source}{r.gap?' · Quote gap':''}</small>
   </article>;
 };
 const grid={display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,270px),1fr))',gap:10};
 return <section aria-label="Early entry targets" style={{...box,marginBottom:12,border:'2px solid #2563eb'}}>
   <h2 style={{margin:0,fontSize:19}}>EARLY ENTRY · T1 / T2 / SL</h2>
   <p style={{fontSize:13,margin:'6px 0 10px'}}>Today · CE / PE paper buys · Up to 3 equal entries per trade · Original targets and SL. Separate from confirmed entries.</p>
   {failed&&<p role="alert" style={{color:'#92400e'}}>Journal refresh unavailable. Saved levels may be out of date.</p>}
   {open.length?<div style={grid}>{open.map(card)}</div>:!failed&&<p>{report?.date===day?'No open early paper buys.':'Checking saved entries…'}</p>}
   {closed.length>0&&<details style={{marginTop:10}}><summary>Today’s closed and unverified entries ({closed.length})</summary><div style={grid}>{closed.map(card)}</div></details>}
 </section>;
}

function MarketSignals({showJournal,symbol,data,error,busy,positions,onOpen,onRecord,refresh}){

const [snapshots,setSnapshots]=useState({}),[clock,setClock]=useState(()=>Date.now());
const positionKey=JSON.stringify([...MARKETS,...RETIRED].map(k=>[k,positions[k]?.key||'',positions[k]?.expiry||'']));
useEffect(()=>{const id=setInterval(()=>setClock(Date.now()),5000);return()=>clearInterval(id);},[]);
useEffect(()=>{let active=true,running=false,controller;const watched=JSON.parse(positionKey);
async function scan(){if(running||document.visibilityState==='hidden'||Date.now()<clientCooldownUntil)return;running=true;try{for(const [k,key,expiry] of watched){if(!active||k===symbol||document.visibilityState==='hidden'||Date.now()<clientCooldownUntil)continue;controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),25000);try{const q=new URLSearchParams({symbol:k,scan:'1'});if(key)q.set('watch',key);if(expiry)q.set('expiry',expiry);const res=await fetch('/api/stocks?'+q,{cache:'no-store',signal:controller.signal});const d=await res.json();if(rateLimited(d))clientCooldownUntil=Date.now()+90000;if(active)setSnapshots(old=>({...old,[k]:res.ok&&d.ok&&d.symbol===k?{data:d}:{data:old[k]?.data,error:d.error||'Feed unavailable'}}));}catch{if(active)setSnapshots(old=>({...old,[k]:{data:old[k]?.data,error:'Market scan unavailable; retrying automatically.'}}));}finally{clearTimeout(timeout);}}}finally{running=false;}}
void scan();const id=setInterval(scan,75000);document.addEventListener('visibilitychange',scan);return()=>{active=false;clearInterval(id);document.removeEventListener('visibilitychange',scan);controller?.abort();};},[symbol,positionKey,refresh]);
const rows=MARKETS.map(k=>{const selected=k===symbol,entry=selected?{data:data?.symbol===k?data:null,error}:snapshots[k]||{},d=entry.data,p=d?.paperRecording?.status==='OPEN'?{...d.paperRecording.position,mode:'regular'}:positions[k]?.mode==='expiry'?positions[k]:null,age=d?.asOf?clock-Date.parse(d.asOf):Infinity,valid=!entry.error&&clock>=clientCooldownUntil&&age>=-10000&&age<=90000&&d?.candleFresh&&d?.inHours,signal=d?.signal,quoteAge=signal?.quoteTime?clock-Date.parse(signal.quoteTime):Infinity,ready=Boolean(valid&&d.paperRecording?.status==='OPEN'&&d.paperRecording.position?.key===signal?.key&&signal&&['CE','PE'].includes(signal.side)&&[signal.entry,signal.stop,signal.target1,signal.target].every(v=>Number.isFinite(v)&&v>0)&&signal.stop<signal.entry&&signal.entry<signal.target1&&signal.target1<signal.target&&quoteAge>=-10000&&quoteAge<120000&&d.dataCheck?.indexAligned),watch=selected&&p&&d?.expiry===p.expiry?d?.chain?.find(x=>x.strike===p.strike)?.[p.side.toLowerCase()]:d?.watch,watchAge=watch?.quoteTime?clock-Number(watch.quoteTime):Infinity,bid=valid&&p&&d?.expiry===p.expiry&&watch?.key===p.key&&watchAge>=-10000&&watchAge<120000?watch.bid:null;
const ist=new Date(clock+19800000),minute=ist.getUTCHours()*60+ist.getUTCMinutes();
const exit=p?(minute>=(p.mode==='expiry'?900:920)?'Time exit — verify broker quote':bid==null?'Exit watch: fresh quote unavailable':bid<=p.stop?'Stop reached — verify bid':bid>=p.target?'Target reached — verify bid':(p.side==='CE'&&d.spot<=p.spotStop)||(p.side==='PE'&&d.spot>=p.spotStop)?'Underlying invalidation — review exit':p.target1!=null&&bid>=p.target1?'Target 1 reached — review paper exit or stop':'Monitoring paper position'):null;
return {k,d,p,bid,exit,ready,signal,entry,age,valid};}).sort((a,b)=>Number(b.ready&&!b.p)-Number(a.ready&&!a.p)||Number(Boolean(b.p))-Number(Boolean(a.p))||((b.age<=90000?b.d?.weighted?.score:0)||0)-((a.age<=90000?a.d?.weighted?.score:0)||0));
const best=rows.find(x=>x.ready&&x.p);const openRows=rows.filter(x=>x.p);
const checking=rows.some(x=>!x.d&&!x.entry.error);const cooldown=clock<clientCooldownUntil;
return <section aria-label="All market signals" style={{...box,margin:'12px 0',border:'2px solid #94a3b8'}}><h2 style={{margin:'0 0 6px'}}>ALL MARKET SIGNALS</h2><p style={{margin:'0 0 12px'}}><strong>{cooldown?'Groww rate limit — cooling down; entry blocked':best?'Recorded paper setup available':checking?'Scanning active markets…':'No fresh confirmed entry at present'}</strong> · Nifty, Bank Nifty, Sensex and MIDCPNIFTY scanned regardless of selected chart. Commodities have a separate admin page. Retired stock trades remain in history. Selected instrument refreshes every 60s; others sequentially while visible. Scheduled server scans also attempt confirmed regular paper recording for enrolled admin accounts. Other instruments use nearest expiry, or the watched expiry. Stale setups are hidden.</p>{showJournal&&<EarlyTargets rows={rows} clock={clock} refresh={refresh}/>}<ClearTradeList rows={rows} onOpen={onOpen}/><section aria-label="Best trade setup" style={{...box,border:'2px solid '+(best?'#15803d':'#94a3b8'),marginBottom:12}}><h2 style={{margin:'0 0 6px'}}>BEST TRADE SETUP</h2>{best?<><h3 style={{margin:'6px 0',color:best.signal.side==='CE'?'#15803d':'#b91c1c'}}>{marketLabel(best.k)} — {best.signal.strike} {best.signal.side} ({best.signal.side==='CE'?'CALL':'PUT'})</h3><strong>Score {best.d.weighted?.score}/100 · {best.d.weighted?.tier}</strong><EntryExitPanel d={best.d} p={best.p} bid={best.bid} exit={best.exit}/><p style={{fontSize:13}}>Setup: {best.signal.pattern||'Weighted strategy'} · Snapshot {time(best.d.asOf)} IST. Highest score among fresh scans matching a recorded position.</p><p style={{fontSize:12}}>Saved in the recommendation log.</p> <button style={btn} onClick={()=>onOpen(best.k,best.d.expiry)}>View analysis</button><details><summary>Strategy points</summary><ScorePoints weighted={best.d.weighted}/></details></>:<><strong>WAIT / NO CONFIRMED ENTRY</strong><p>No recorded position matches the current fresh setup.</p><p style={{fontSize:13}}>{cooldown?'API cooldown active.':checking?'Market scan in progress.':rows.filter(x=>x.valid).length+' of '+MARKETS.length+' instruments have fresh candle snapshots.'}</p></>}</section><CompactIndexScores rows={rows} clock={clock} onOpen={onOpen}/><BooksAutomaticSetups rows={rows} clock={clock}/><ExpiryWatch rows={rows} clock={clock} onRecord={onRecord} onOpen={onOpen}/>{openRows.length>0&&<section style={{...box,marginBottom:12}}><h3>Open paper positions — exit watch</h3>{openRows.map(x=><div key={x.k}><strong>{marketLabel(x.k)}</strong><EntryExitPanel d={x.d} p={x.p} bid={x.bid} exit={x.exit}/><button style={btn} onClick={()=>onOpen(x.k,x.p.expiry)}>Manage paper position</button></div>)}</section>}<details><summary style={{cursor:'pointer',fontWeight:700,marginBottom:8}}>Active markets — scores and research details</summary><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(225px,1fr))',gap:10}}>{rows.map(x=>{const {k,d,p,exit,bid,ready,signal,entry,age}=x;return <article key={k} style={{...box,borderColor:ready&&!p?'#15803d':p?'#2563eb':'#cbd5e1',background:ready&&!p?'#f0fdf4':'#fff'}}><h3 style={{margin:'0 0 6px'}}>{marketLabel(k)}</h3><p style={{margin:'0 0 6px'}}>Spot {fmt(d?.spot)} · RSI {fmt(d?.metrics?.rsi)} · PCR {fmt(d?.metrics?.pcr)}</p><strong style={{color:p?'#1d4ed8':ready?(signal.side==='CE'?'#15803d':'#b91c1c'):'#92400e'}}>{p?'OPEN PAPER POSITION':entry.error?'FEED UNAVAILABLE':!d?'SCANNING':age>90000?'STALE — WAIT':ready?signal.strike+' '+signal.side+' — PAPER SETUP':'WAIT / NO TRADE'}</strong>{p?<><p>{p.strike} {p.side} · {p.expiry} · Entry ₹{fmt(p.entry)} · Bid ₹{fmt(bid)} · SL ₹{fmt(p.stop)} · Target ₹{fmt(p.target)}</p><p>{exit}</p></>:ready?<><p>Expiry {d.expiry} · Entry ₹{fmt(signal.entry)} · SL ₹{fmt(signal.stop)} · T1 ₹{fmt(signal.target1)} · T2 ₹{fmt(signal.target)}</p><small>Last trade {time(signal.quoteTime)} IST</small></>:<p style={{fontSize:13}}>{entry.error||(!d?'Awaiting snapshot.':age>90000?'Refresh pending; old signal hidden.':signal?.reason||'Waiting for data.')}</p>}<EntryExitPanel d={age>=-10000&&age<=90000?d:null} p={p} ready={ready} bid={bid} exit={exit}/>{age>=-10000&&age<=90000&&<ScorePoints weighted={d?.weighted}/>} {d?.directionalWatch&&age>=-10000&&age<=90000&&d.inHours&&d.candleFresh&&!ready&&!p&&<div style={{padding:8,margin:'8px 0',border:'1px solid #cbd5e1',borderRadius:8,background:'#f8fafc'}}><strong style={{color:d.directionalWatch.side==='PE'?'#b91c1c':d.directionalWatch.side==='CE'?'#15803d':'#475569'}}>{d.directionalWatch.side==='NEUTRAL'?'No directional watch':d.directionalWatch.side+' WATCH — NOT AN ENTRY'}</strong><p style={{fontSize:13,margin:'5px 0'}}>CALL filters {d.directionalWatch.counts.ce}/{d.directionalWatch.filterTotal} · PUT filters {d.directionalWatch.counts.pe}/{d.directionalWatch.filterTotal}</p>{d.directionalWatch.pattern&&<p style={{fontSize:13}}>{d.directionalWatch.pattern}</p>}{d.directionalWatch.pending.length>0&&<p style={{fontSize:12}}>Pending: {d.directionalWatch.pending.join(', ')}</p>}{d.directionalWatch.blocked.length>0&&<p style={{fontSize:12}}>Entry blocked: {d.directionalWatch.blocked.join(', ')}</p>}<small>Filter count is not a probability. Experimental observation only.</small></div>}{d?.atmQuote&&<div style={{margin:'10px 0',borderTop:'1px solid #e2e8f0',paddingTop:8}}><strong>ATM option prices — {d.expiry}</strong>{['ce','pe'].map(side=>{const leg=d.atmQuote[side];const qAge=leg?.quoteTime?clock-Number(leg.quoteTime):Infinity;const current=age>=-10000&&age<=90000&&d.inHours&&qAge>=-10000&&qAge<120000&&leg?.bid>0&&leg?.ask>=leg.bid;return <p key={side} style={{fontSize:13,margin:'6px 0'}}><b>{d.atmQuote.strike} {side.toUpperCase()}</b> · LTP ₹{fmt(leg?.quoteLtp??leg?.ltp)} · {current?'Current ask ₹'+fmt(leg?.ask):'Ask not verified'}{current?' · Bid ₹'+fmt(leg?.bid):' · Last price only'}<br/><small>{leg?.quoteTime?time(leg.quoteTime)+' IST':'Trade timestamp unavailable'}{current?' · '+(leg?.bookSource||'quote'):' — '+(leg?.quoteStatus||'Fresh two-sided quote unavailable')+'; do not use as live entry'}</small></p>})}<small>Market quotes only. WAIT means no confirmed paper entry, even when a price is available.</small></div>}<p style={{fontSize:12,color:'#475569'}}>Snapshot {time(d?.asOf)} IST</p><button style={btn} onClick={()=>onOpen(k,p?.expiry||d?.expiry||'')}>Open {marketLabel(k)} details</button></article>})}</div></details><small>Paper setups only, not guaranteed outcomes. A setup may expire before you open it. Scanner uses weighted entry rules and mandatory checks; scores are not win probabilities; no real orders or alerts outside the Stocks tab.</small></section>
}
export default function StocksDashboard({booksOnly=false,showJournal=false}={}){
const [symbol,setSymbol]=useState('NIFTY'),[expiry,setExpiry]=useState(''),[data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(true),[refresh,setRefresh]=useState(0),[positions,setPositions]=useState({}),[history,setHistory]=useState([]);
const watchKey=positions[symbol]?.key||'';
useEffect(()=>{let active=true,running=false,controller;setData(null);setError('');setBusy(true);
async function load(){if(running||document.visibilityState==='hidden'||Date.now()<clientCooldownUntil)return;running=true;controller=new AbortController();try{const p=new URLSearchParams({symbol});if(expiry)p.set('expiry',expiry);if(watchKey)p.set('watch',watchKey);const res=await fetch('/api/stocks?'+p,{cache:'no-store',signal:controller.signal});const d=await res.json();if(rateLimited(d))clientCooldownUntil=Date.now()+90000;if(!active)return;if(!res.ok||!d.ok){setError(d.error||'Market data unavailable');}else{setData(d);setError('');}}catch(e){if(active){setError('Market data unavailable. No new signal.');}}finally{running=false;if(active)setBusy(false);}}
void load();const id=setInterval(load,60000);document.addEventListener('visibilitychange',load);return()=>{active=false;clearInterval(id);document.removeEventListener('visibilitychange',load);controller?.abort();};},[symbol,expiry,refresh,watchKey]);
const m=data?.metrics||{},s=data?.signal,p=data?.paperRecording?.status==='OPEN'?{...data.paperRecording.position,mode:'regular'}:positions[symbol]?.mode==='expiry'?positions[symbol]:null,fresh=Boolean(!error&&Date.now()>=clientCooldownUntil&&data?.candleFresh&&data?.inHours&&Date.now()-Date.parse(data.asOf)<=90000),match=p&&data?.expiry===p.expiry;
const watched=match?data.chain.find(x=>x.strike===p.strike)?.[p.side.toLowerCase()]:null;
const current=watched?.quoteTime&&Date.now()-watched.quoteTime>=-10000&&Date.now()-watched.quoteTime<120000?watched.bid:null;
const localMinutes=()=>{const a=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date()).split(':');return Number(a[0])*60+Number(a[1]);};
const exit=p?(localMinutes()>=(p.mode==='expiry'?900:920)?'Time exit: '+(p.mode==='expiry'?'3:00':'3:20')+' PM IST; check broker quote.':!fresh||!match||current==null?'Quote unavailable — check broker; no verified exit.':current<=p.stop?'Indicative stop reached — verify executable bid.':current>=p.target?'Indicative target reached — verify executable bid.':(p.side==='CE'&&data.spot<=p.spotStop)||(p.side==='PE'&&data.spot>=p.spotStop)?'Underlying invalidation — review exit.':p.target1!=null&&current>=p.target1?'Target 1 reached — review paper exit or stop.':'Monitoring (indicative bid)'):null;
function recordFrom(k,d,mode='regular'){if(mode==='regular'){setSymbol(k);setExpiry(d?.expiry||'');setRefresh(v=>v+1);return;}const t=Date.now(),isExpiry=mode==='expiry',q=isExpiry?d?.expiryPaper?.signal:d?.signal,quoteAge=t-Date.parse(q?.quoteTime||''),age=t-Date.parse(d?.asOf||''),minute=localMinutes(),checks=isExpiry?d?.expiryPaper?.gates:d?.weighted?.gates,score=isExpiry?q?.score:d?.weighted?.score;const allowed=(!isExpiry||d?.expiryPaper?.active&&d.expiry===d.expiryPaper.expiry&&q?.entry>=3&&q.entry<=10&&minute>=570);if(!q||!['CE','PE'].includes(q.side)||d.symbol!==k||!d.candleFresh||!d.inHours||!d.dataCheck?.indexAligned||!checks?.length||!checks.every(x=>x.ok)||!Number.isFinite(score)||score<(isExpiry?85:75)||!allowed||t<clientCooldownUntil||minute>=(isExpiry?870:910)||!Number.isFinite(age)||age< -10000||age>90000||!Number.isFinite(quoteAge)||quoteAge< -10000||quoteAge>=(isExpiry?30000:120000)){setError('Paper setup is no longer fresh or eligible; review the next scan.');return;}setPositions(v=>v[k]?v:{...v,[k]:{...q,mode,expiry:d.expiry,opened:new Date(t).toISOString()}});setSymbol(k);setExpiry(d.expiry);}function record(){recordFrom(symbol,data);}
function close(){if(!p||p.mode!=='expiry')return;setHistory(h=>[{symbol,...p,exit:current,closed:new Date().toISOString(),note:exit},...h]);setPositions(v=>{const n={...v};delete n[symbol];return n});}
const near=data?.chain?.slice(Math.max(0,data.chain.findIndex(x=>x.strike===m.atm)-10),data.chain.findIndex(x=>x.strike===m.atm)+11)||[];
return <main style={{padding:'16px clamp(10px,3vw,28px)',background:'#f1f5f9',color:'#0f172a',minHeight:'70vh'}}>
<h1 style={{margin:'0 0 6px'}}>{booksOnly?'Books Strategy — Precision Research':'Index options research'}</h1><p style={{margin:'0 0 14px'}}>Admin only · NSE NIFTY / BANK NIFTY / MIDCPNIFTY · BSE SENSEX · Experimental paper-trading dashboard. Stock options can involve physical settlement at expiry; this paper strategy blocks entries within 3 calendar days of expiry. No orders are sent.</p>
<div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center'}}>{MARKETS.map(x=><button key={x} style={{...btn,background:symbol===x?'#dbeafe':'#fff'}} onClick={()=>{setSymbol(x);setExpiry(positions[x]?.expiry||'');}}>{x}</button>)}<select aria-label="Expiry" value={expiry||data?.expiry||''} onChange={e=>setExpiry(e.target.value)} style={btn}><option value="">Nearest expiry</option>{(data?.expiries||[]).map(x=><option key={x}>{x}</option>)}</select><button style={btn} onClick={()=>setRefresh(v=>v+1)}>Refresh</button></div>
<div hidden={booksOnly}><MarketSignals showJournal={showJournal&&!booksOnly} symbol={symbol} data={data} error={error} busy={busy} positions={positions} refresh={refresh} onRecord={recordFrom} onOpen={(k,e)=>{setSymbol(k);setExpiry(e);setRefresh(v=>v+1);}}/></div>
{booksOnly?<BooksStrategy data={data} symbol={symbol} fresh={fresh} error={error} busy={busy}/>:<>
<StrategyPerformanceTabs symbol={symbol} snapshot={data} fresh={fresh&&!error} error={error} busy={busy}/>

<p style={{fontSize:13,color:'#475569'}}>Refresh every 60 seconds while this tab is visible. Rate limits trigger an automatic cooldown. Snapshot received: {time(data?.asOf)} IST. Groww feed · chain snapshot has no exchange timestamp; candidate last-trade timestamp is checked before an entry setup. OI day change and bid/ask are available for ATM and watched contracts only. Not tick-by-tick.</p>
{data?.marketMode==='HISTORICAL'&&<div role="status" style={{...box,borderColor:'#d97706',marginTop:12}}><strong>HISTORICAL / WATCH ONLY — NO NEW ENTRY</strong><p>Last available candle session: {data.sessionDate||'Unavailable'}. {data.chainSource||'Option chain unavailable; no values fabricated.'}</p>{data.chainReceivedAt&&<small>Chain received / saved: {time(data.chainReceivedAt)} IST. This is not the exchange quote time.</small>}</div>}{busy&&!data&&<p>Loading market data…</p>}{error&&<div role="alert" style={{...box,borderColor:'#f59e0b'}}><strong>WAIT — feed unavailable</strong><p>{error}</p><a href="https://groww.in/trade-api/api-keys" target="_blank" rel="noreferrer">Groww API keys / daily approval</a></div>}
{p&&<div style={{...box,marginTop:12}}><h2>Open paper position — {symbol} {p.strike} {p.side}</h2><p>Expiry {p.expiry} · Entry {fmt(p.entry)} · Stop {fmt(p.stop)} · T1 {fmt(p.target1)} · T2 {fmt(p.target)} · Indicative bid {fmt(current)} · P/L per unit {fmt(current==null?null:current-p.entry)}</p><p><strong>{exit}</strong></p><button style={btn} onClick={close}>Record paper exit / close watch</button>{!match&&<button style={btn} onClick={()=>setExpiry(p.expiry)}>Return to position expiry</button>}</div>}
{data&&<details style={{...box,marginTop:12}}><summary style={{fontWeight:700,cursor:'pointer'}}>Selected instrument — detailed analysis and option chain</summary>{data.dataCheck&&<section style={{...box,marginTop:12}}><strong>{data.dataCheck.exchange} exchange feed via Groww</strong><p>Live index LTP {fmt(data.dataCheck.indexLtp)} · Chain spot {fmt(data.dataCheck.chainSpot)} · Difference {fmt(data.dataCheck.indexGap)} points</p><p style={{color:data.dataCheck.indexAligned?'#15803d':'#b45309'}}>{data.dataCheck.indexAligned?'Price cross-check passed':'Price cross-check pending / mismatch — no entry'}</p><small>Independent endpoint of the same provider, not an independent exchange feed. Received {time(data.dataCheck.indexReceivedAt)} IST; LTP endpoint does not provide exchange timestamp.</small><p><a target="_blank" rel="noreferrer" href={data.dataCheck.exchange==='NSE'?'https://www.nseindia.com/option-chain':'https://www.bseindia.com/markets/Derivatives/DeriReports/OptionChain.aspx'}>Official exchange option chain (manual cross-check)</a></p></section>}<div style={{...box,marginTop:12,display:'flex',flexWrap:'wrap',gap:14,alignItems:'center'}}><strong>Historical warm-up: {data.history?.sessions||0} previous sessions · {data.history?.candles||0} candles</strong><span>{data.history?.from||'—'} to {data.history?.to||'—'}</span><span>Today completed: {data.history?.completedToday??'—'}</span><strong style={{color:m.supertrendDirection==='BULLISH'?'#15803d':m.supertrendDirection==='BEARISH'?'#dc2626':'#475569'}}>Supertrend: {m.supertrendDirection||'Waiting'}</strong><span>MACD: {m.macdHist==null?'Waiting':m.macdHist>0?'Positive':m.macdHist<0?'Negative':'Flat'}</span>{!data.history?.sessions&&<strong style={{color:'#b45309'}}>Historical feed unavailable; using today only.</strong>}</div><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(140px,1fr))',gap:8,marginTop:14}}>{[['Index spot',data.spot],['PCR (full chain OI)',m.pcr],['Call OI',m.callOI],['Put OI',m.putOI],['ATM Call OI day change',m.callChange],['ATM Put OI day change',m.putChange],['RSI 14 (5m)',m.rsi],['EMA 9',m.ema9],['EMA 21',m.ema21],['EMA 50',m.ema50],['MACD (12,26)',m.macd],['MACD signal (9)',m.macdSignal],['MACD histogram',m.macdHist],['Supertrend (10,3)',m.supertrend],['BB upper (20,2)',m.bbUpper],['BB middle',m.bbMid],['BB lower',m.bbLower],['ATR 14',m.atr],['Previous high',m.previousHigh],['Previous low',m.previousLow],['Previous close',m.previousClose],['Daily pivot',m.pivot],['Pivot R1',m.pivotR1],['Pivot S1',m.pivotS1],['Opening 15m high',m.openingHigh],['Opening 15m low',m.openingLow],['Put OI support',m.support],['Call OI resistance',m.resistance],['Max pain',m.maxPain],['ATM',m.atm]].map(([label,val])=><div key={label} style={box}><small>{label}</small><div style={{fontWeight:800,fontSize:19}}>{fmt(val)}</div></div>)}</div>
<section style={{...box,marginTop:12}}><h2 style={{marginTop:0}}>Confirmed entry & exit plan — {p?'Recorded paper position':'WAIT / NO NEW PAPER ENTRY'}</h2><p>{s?.reason}</p><EntryExitPanel d={data} p={p} ready={false} bid={current} exit={exit}/><ScorePoints weighted={data.weighted}/>{fresh&&data.precision&&<details style={{margin:'10px 0'}}>
 <summary>Books research checks · {data.precision.decision}</summary>
 <p>Paper research alongside the Mayavi setup.</p>
 {data.precision.gates?.map(check=><div key={check.label}>{check.ok?'PASS':'WAIT'} · {check.label}</div>)}
</details>}{data.diagnostics&&<div style={{marginTop:10}}><h3>Why WAIT? — CE / PE confirmation</h3><p>Last completed candle: {time(data.diagnostics.lastCompletedAt)} IST · Breakout reference high: {fmt(data.diagnostics.triggerHigh)} · Breakdown reference low: {fmt(data.diagnostics.triggerLow)}</p><div style={{display:'flex',flexWrap:'wrap',gap:6}}>{data.diagnostics.readiness.map(x=><span key={x.label} style={{padding:'4px 8px',borderRadius:6,background:x.ok?'#dcfce7':'#fef3c7',color:x.ok?'#166534':'#92400e'}}>{x.ok?'✓':'Pending'} {x.label}</span>)}</div><table style={{width:'100%',borderCollapse:'collapse',marginTop:10,textAlign:'left'}}><thead><tr><th>Filter</th><th>CALL</th><th>PUT</th></tr></thead><tbody>{data.diagnostics.checks.map(x=><tr key={x.label}><td style={{padding:6,borderBottom:'1px solid #e2e8f0'}}>{x.label}</td>{['ce','pe'].map(k=><td key={k} style={{padding:6,color:x[k]?'#15803d':'#b45309'}}>{x[k]?'Pass':'Not met'}</td>)}</tr>)}</tbody></table><small>Checklist is not a probability or a recommendation. A failed filter does not prove the opposite direction.</small></div>}{!p&&data.paperRecording?.reason&&<p>{data.paperRecording.reason}</p>}</section>
{data.research&&<section style={{...box,marginTop:12}}><h2>F&O research strategy — multi-timeframe</h2><p>Experimental research only · distinct from the existing paper entry plan. Not a live trading recommendation.</p><p><strong>15-minute trend: {data.research.higherTrend}</strong> · EMA 9 {fmt(data.research.h9)} / EMA 21 {fmt(data.research.h21)}</p><p>CALL pattern: {data.research.setups.ce||'None'} · PUT pattern: {data.research.setups.pe||'None'}</p><p><strong>Research filter result: {data.research.side}</strong>{data.research.strategy?' — '+data.research.strategy:''}. Candidate spread and fresh executable quote still need confirmation; no separate trade entry is issued by this panel.</p><table style={{width:'100%',textAlign:'left',borderCollapse:'collapse'}}><thead><tr><th>Research filter</th><th>CALL</th><th>PUT</th></tr></thead><tbody>{data.research.checks.map(x=><tr key={x.label}><td style={{padding:6,borderBottom:'1px solid #e2e8f0'}}>{x.label}</td>{['ce','pe'].map(k=><td key={k} style={{color:x[k]?'#15803d':'#b45309'}}>{x[k]?'Pass':'Not met'}</td>)}</tr>)}</tbody></table><h3>Futures market confirmation</h3>{data.research.futures.available?<><p>{data.research.futures.key} · {data.research.futures.fresh?'Recent completed candle':'Stale candle'} · {time(data.research.futures.asOf)} IST</p><p>Futures close {fmt(data.research.futures.lastClose)} · Approximate session VWAP {fmt(data.research.futures.vwap)} · OI {fmt(data.research.futures.oi)} · OI change since first completed candle {fmt(data.research.futures.oiChange)} · Session price change {fmt(data.research.futures.sessionChange)}</p><p>Futures relative to VWAP: {data.research.futures.direction||'Unavailable'}</p></>:<p>{data.research.futures.reason}</p>}<small>VWAP is an approximation using completed 5-minute futures candle typical prices and volumes. OI is context, not proof of buyer/writer direction. Numerical filters are proposed and have not been backtested. Futures execution and position sizing are not implemented.</small></section>}
<section style={{...box,marginTop:12}}><h2>5-minute candles — {data.marketMode==='HISTORICAL'?(data.sessionDate||'Historical session'):'Today'}</h2><CandleChart candles={data.candles}/><small>Indicators use up to ten calendar days of earlier completed trading-session candles plus today's completed candles. Chart shows the selected available session; historical mode is read-only. New setups require at least three completed candles today, weighted score of 75 or higher and all mandatory checks. Bollinger Bands and pivots are context, not independent trade guarantees. Index VWAP is omitted because spot index volume is not reliable.</small></section>
<section style={{...box,marginTop:12}}><h2>Option chain near ATM — {data.expiry||'Unavailable'}</h2>{data.marketMode==='HISTORICAL'&&<p>{data.chainSource||'No verified option chain available.'} {data.chainReceivedAt?'Received / saved '+time(data.chainReceivedAt)+' IST':''}</p>}<div style={{overflowX:'auto'}}><table style={{borderCollapse:'collapse',width:'100%',fontSize:12,whiteSpace:'nowrap',textAlign:'right'}}><thead><tr>{['CE OI','CE ΔOI','CE Vol','CE IV','CE Delta','CE Bid','CE Ask','CE LTP','Strike','PE LTP','PE Bid','PE Ask','PE Delta','PE IV','PE Vol','PE ΔOI','PE OI'].map(x=><th key={x} style={{padding:8,background:'#e2e8f0'}}>{x}</th>)}</tr></thead><tbody>{near.map(x=><tr key={x.strike} style={{background:x.strike===m.atm?'#fef3c7':'#fff'}}>{[x.ce.oi,x.ce.oiChange,x.ce.volume,x.ce.iv,x.ce.delta,x.ce.bid,x.ce.ask,x.ce.ltp,x.strike,x.pe.ltp,x.pe.bid,x.pe.ask,x.pe.delta,x.pe.iv,x.pe.volume,x.pe.oiChange,x.pe.oi].map((v,i)=><td key={i} style={{padding:8,borderBottom:'1px solid #e2e8f0',fontWeight:i===8?800:400}}>{fmt(v)}</td>)}</tr>)}</tbody></table></div></section></details>}
<section style={{...box,marginTop:12}}><h2>Paper entry / exit log (this tab session)</h2>{history.length?history.map((x,i)=><p key={i}>{x.symbol} {x.strike} {x.side} · {time(x.opened)} → {time(x.closed)} · Entry {fmt(x.entry)} / indicative exit {fmt(x.exit)} · {x.note}</p>):<p>No completed paper trades yet.</p>}<small>Open watches and logs are cleared on page reload or logout. No broker position monitoring, background alerts, real fills, or backtested accuracy.</small></section>
</>}
</main>
}
