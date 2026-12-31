export const sessions = ['Feb/March','May/June','Oct/Nov'];
export const columns = {subject:'Subject',year:'Paper year',session:'Exam session',marks:'Marks obtained',total:'Total marks',status:'Status',remarks:'Remarks / weak topics'};
export const empty = () => Object.fromEntries(Object.keys(columns).map(k=>[k,'']));
export const filled = row => Object.values(row).some(v=>v.trim());
export function problem(row){
  if (row && typeof row==='object'){
    const {combo='',partner='',practical='',...base}=row;
    if(typeof combo!=='string'||(combo && !/^2[123],4[123](,[56][123])?$/.test(combo)))return 'Invalid paper combination';
    for(const [value,max] of [[partner,130],[practical,40]]){
      if(typeof value!=='string'||(value && (!/^\d{1,3}(\.\d{1,2})?$/.test(value)||+value>max)))return 'Check A* marks';
    }
    row=base;
  }
  // Papers saved before the session column was added have no session.
  if (row && typeof row==='object' && !Object.hasOwn(row,'session')) row={...row,session:''};
  if (!row || Object.keys(row).length!==Object.keys(columns).length || Object.keys(columns).some(k=>typeof row[k]!=='string'||row[k].length>2000)) return 'Invalid row';
  if (row.session && !sessions.includes(row.session)) return 'Choose a valid exam session';
  if (!row.subject.trim()) return 'Enter a subject';
  if (!/^[1-9]\d{3}$/.test(row.year)) return 'Enter a four-digit year';
  for(const key of ['marks','total']){
    if(row[key] && !/^\d{1,7}(\.\d{1,2})?$/.test(row[key])) return 'Use positive numbers or zero, up to two decimal places';
  }
  if(row.total && (+row.total===0 || +row.marks>+row.total)) return 'Total must be above zero and at least the marks obtained';
}
export function percent(row){
  return row.marks!=='' && +row.total>0 && +row.marks<=+row.total && +row.marks>=0
    ? (100*row.marks/row.total).toFixed(2)+'%' : '—';
}
export function summary(rows){
  const years = new Map();
  for(const row of rows){
    if(problem(row)) continue;
    if(!years.has(row.year)) years.set(row.year,{year:row.year,count:0,graded:0,marks:0,total:0});
    const y=years.get(row.year);
    y.count++;
    if(!row.marks || !row.total || !/^(complete[d]?|done|finished|पूरा|पूर्ण)?$/i.test(row.status.trim())) continue;
    y.graded++;
    y.marks=+(y.marks + Number(row.marks)).toFixed(2);
    y.total=+(y.total + Number(row.total)).toFixed(2);
  }
  return [...years.values()].sort((a,b)=>b.year-a.year);
}

const defaults=['Physics','Chemistry','Bio','Maths'];
const aliases=new Map(defaults.map(s=>[s.toLowerCase(),s]));
aliases.set('biology','Bio');
aliases.set('math','Maths');
aliases.set('mathematics','Maths');
function subjectName(value){
  const name=value.trim();
  return aliases.get(name.toLowerCase()) || name;
}
export function subjectOptions(papers){
  return [...new Set([...defaults,...papers.map(r=>subjectName(r.subject))])];
}
export function subjectRows(papers,subject){
  return papers.filter(r=>subjectName(r.subject)===subject);
}
export function mergeSubject(papers,subject,rows){
  const others=papers.filter(r=>subjectName(r.subject)!==subject);
  return [...others,...rows.filter(filled).map(r=>({...r,subject}))];
}

// Each sheet stores all subjects. Older rows without a session have no complete key.
export function duplicatePaper(rows,previous=[]){
  const key=r=>JSON.stringify([subjectName(r.subject).toLowerCase(),r.year,r.session]);
  const existing=new Map();
  for(const r of previous){
    if(r.session) existing.set(key(r),(existing.get(key(r))||0)+1);
  }
  const seen=new Map();
  for(const [index,r] of rows.entries()){
    if(!r.session || !/^[1-9]\d{3}$/.test(r.year))continue;
    const id=key(r);
    const entry=seen.get(id) || {first:index+1,count:0};
    seen.set(id,entry);
    // Allow old duplicates to remain or be reduced while editing other records.
    if(++entry.count>Math.max(1,existing.get(id)||0)){
      return {first:entry.first,repeat:index+1,label:subjectName(r.subject)+' '+r.year+' '+r.session};
    }
  }
}
