import tables from './cambridgeThresholds.mjs';
import {problem} from './paperNotes.mjs';

export const codes={Physics:'0625',Chemistry:'0620',Bio:'0610',Maths:'0580'};
export const series={'Feb/March':'march','May/June':'june','Oct/Nov':'november'};

export function componentGrade(row,subject,mcq){
  const code=codes[subject];
  const table=tables[code+'-'+row.year+'-'+series[row.session]];
  if(problem(row)||!row.marks||!row.total||!row.session)return {label:'—'};
  if(!table)return {label:'N/A',detail:'No matching Cambridge IGCSE table'};
  // Maths has two Extended written papers and no multiple-choice paper.
  const allowed=code==='0580'?(mcq?'':'24'):(mcq?'2':'4');
  const variants=Object.entries(table.rows).filter(([id,values])=>
    allowed.includes(id[0]) && values[0]===Number(row.total));
  if(!variants.length)return {label:'N/A',detail:'No matching component for these total marks',source:table.source};
  const grades=variants.map(([id,[max,...cuts]])=>{
    const index=cuts.findIndex(cut=>cut!==null && Number(row.marks)>=cut);
    return {id,grade:index<0?'U':'ABCDEFG'[index]};
  });
  const label=[...new Set(grades.map(g=>g.grade))].sort().join('/');
  return {label,source:table.source,detail:grades.map(g=>code+'/'+g.id+' '+g.grade).join(' · ')};
}
