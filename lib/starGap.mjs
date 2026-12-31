import thresholds from './starThresholds.mjs';
import tables from './cambridgeThresholds.mjs';
import {codes,series} from './componentGrade.mjs';
import {problem,subjectRows} from './paperNotes.mjs';

function complete(row){
  return !problem(row) && row.marks!=='' && /^(completed?|done|finished|पूरा|पूर्ण)?$/i.test(row.status.trim());
}
function range(values){
  const a=Math.min(...values),b=Math.max(...values);
  return a===b?String(a):a+'–'+b;
}
export function starGap(row,subject,mcq,others=[]){
  if(!row.year||!row.session||!row.total)return {label:'—'};
  const key=codes[subject]+'-'+row.year+'-'+series[row.session];
  const options=thresholds[key];
  const maths=subject==='Maths';
  if(!options || (maths && mcq))return {label:'N/A'};
  const pairMax=maths?200-Number(row.total):mcq?80:40;
  const possible=Object.keys(options).filter(combo=>{
    const ids=combo.split(',');
    const available=ids.slice(0,2).map(id=>tables[key].rows[id][0]);
    return maths?available.includes(+row.total):available[mcq?0:1]===+row.total;
  });
  if(!possible.length)return {label:'N/A'};
  const selected=possible.includes(row.combo)?[row.combo]:possible;

  const matching=others.filter(r=>r.year===row.year && r.session===row.session &&
    Number(r.total)===pairMax && complete(r) && (!r.combo||selected.includes(r.combo)));
  const auto=matching.length===1?matching[0].marks:'';
  const linked=matching.length===1 && !row.partner?matching[0]:null;
  const cuts=linked?.combo?[options[linked.combo]]:selected.map(c=>options[c]);
  const autoPractical=linked?.practical||'';
  const practical=row.practical||autoPractical;
  const pair=row.partner||auto;
  const result={possible,pairMax,auto,autoPractical,cut:range(cuts),label:'Add marks'};
  if(!complete(row))return {...result,label:'Pending'};
  if(!pair||(!maths&&!practical))return result;
  if(+pair>pairMax)return {...result,label:'Check marks'};
  // Science raw maxima 40, 80, 40 contribute 60, 100, 40. Maths totals 200 directly.
  const total=maths?Number(row.marks)+Number(pair):
    (mcq?row.marks:pair)*1.5+(mcq?pair:row.marks)*1.25+Number(practical);
  const score=Number(total.toFixed(3));
  const gaps=cuts.map(c=>Number(Math.max(0,c-score).toFixed(3)));
  const label=Math.max(...gaps)===0?'A* reached':range(gaps)+' short';
  return {...result,score,label};
}

// Two-paper estimate only. Cambridge publishes separate overall thresholds including ATP.
export function combinedScience(row,subject,others){
  if(!row.year || !row.session)return {};
  const matches=subjectRows(others,subject).filter(r=>r.year===row.year &&
    r.session===row.session && +r.total===40 && complete(r) &&
    (!row.combo || !r.combo || row.combo===r.combo));
  if(matches.length>1)return {ambiguous:true};
  const saved=matches[0];
  const marks=saved?.marks || row.partner;
  if(!marks || +marks>40)return {};
  const result={marks,auto:!!saved};
  if(!complete(row) || +row.total!==80)return result;
  const key=codes[subject]+'-'+row.year+'-'+series[row.session];
  const table=tables[key]?.rows;
  const score=Number((marks*1.5+row.marks*1.25).toFixed(3));
  const combo=row.combo || saved?.combo;
  const grades=new Set();
  for(const option of Object.keys(thresholds[key]||{})){
    if(combo && option!==combo)continue;
    const [m,e]=option.split(',').map(id=>table?.[id]);
    if(m?.[0]!==40 || e?.[0]!==80)continue;
    const index=m.findIndex((cut,i)=>i>0 && cut!=null && e[i]!=null &&
      score>=Number((cut*1.5+e[i]*1.25).toFixed(3)));
    grades.add(index<0?'U':'ABCDEFG'[index-1]);
  }
  return {...result,score,grade:[...grades].sort().join('/')||'N/A'};
}
