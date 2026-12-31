'use client';
import {useEffect,useImperativeHandle,useRef,useState} from 'react';
import {subjectOptions,subjectRows,mergeSubject,duplicatePaper,sessions,columns,empty,filled,problem,percent} from '../lib/paperNotes.mjs';
import {codes,componentGrade} from '../lib/componentGrade.mjs';
import {starGap,combinedScience} from '../lib/starGap.mjs';
import css from './PaperNotes.module.css';

async function request(sheet,body){
  const res=await fetch('/api/paper-notes?sheet='+sheet,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
  const result=await res.json();
  if(!res.ok)throw Error(result.error||'Please try again');
  return result;
}

function Grade({row,subject,mcq,inline=false}){
  const Tag=inline?'span':'td';
  const {label,source,detail}=componentGrade(row,subject,mcq);
  return <Tag title={detail}>{source
    ? <a href={source} target="_blank" rel="noopener noreferrer" aria-label={detail+' • View grade thresholds'}>{label}</a>
    : label}</Tag>;
}

function StarCell({combined,row,subject,mcq,others,busy,update}){
  const gap=starGap(combined?.auto?{...row,partner:''}:row,subject,mcq,others);
  if(!gap.possible)return <td>{gap.label}</td>;
  const maths=subject==='Maths';
  return <td className={css.star}>
    <details>
      <summary>{combined?.score!=null && gap.label==='Add marks'?'Add Practical / ATP':gap.label}</summary>
      <div>Target {gap.cut}/200</div>
      {gap.score!=null && <div>Score {gap.score}/200</div>}
      <label>Papers
        <select disabled={busy} value={row.combo||''} onChange={e=>update({combo:e.target.value})}>
          <option value="">All variants</option>
          {gap.possible.map(c=><option key={c}>{c}</option>)}
        </select>
      </label>
      <label>{maths?'Other paper':mcq?'Extended':'MCQ'} / {gap.pairMax}
        <input disabled={busy} readOnly={!!combined?.auto} type="number" min="0" max={gap.pairMax}
          placeholder={gap.auto!==''?'Saved '+gap.auto:'Marks'} value={combined?.auto?combined.marks:row.partner||''}
          onChange={e=>update({partner:e.target.value})}/>
      </label>
      {!maths && <label>Practical / ATP (40)
        <input disabled={busy} type="number" min="0" max="40" placeholder={gap.autoPractical?'Saved '+gap.autoPractical:'Marks'} value={row.practical||''}
          onChange={e=>update({practical:e.target.value})}/>
      </label>}
    </details>
  </td>;
}

const fields=Object.entries(columns).filter(([key])=>key!=='subject');

export default function PaperNotes(){
  const [sheet,setSheet]=useState('papers');
  const [subject,setSubject]=useState('');
  const [sheets,setSheets]=useState(null);
  const [busy,setBusy]=useState(false);
  const [dirty,setDirty]=useState(false);
  const [loadError,setLoadError]=useState('');
  useEffect(()=>{
    let active=true;
    Promise.all([request('papers'),request('mcq')]).then(([papers,mcq])=>{
      if(active)setSheets({papers,mcq});
    }).catch(e=>{if(active)setLoadError(e.message)});
    return ()=>{active=false};
  },[]);
  const saveRef=useRef(null);
  const [syncError,setSyncError]=useState('');
  useEffect(()=>{
    if(!subject || sheet!=='papers' || subject==='Maths')return;
    let active=true;
    async function sync(){
      try{
        const latest=await request('mcq');
        if(!active)return;
        setSheets(prev=>latest.revision>prev.mcq.revision?{...prev,mcq:latest}:prev);
        setSyncError('');
      }catch{if(active)setSyncError('MCQ refresh failed. Showing last loaded marks.');}
    }
    void sync();
    window.addEventListener('focus',sync);
    return ()=>{active=false;window.removeEventListener('focus',sync);};
  },[subject,sheet]);
  async function choose(nextSubject,nextSheet){
    if(subject===nextSubject && sheet===nextSheet)return;
    if(dirty && !(await saveRef.current?.()))return;
    setDirty(false);
    setSubject(nextSubject);
    setSheet(nextSheet);
  }
  if(!sheets)return <p role="status">{loadError||'Loading notes…'}</p>;
  const options=subjectOptions([...sheets.papers.papers,...sheets.mcq.papers]);
  if(subject && !options.includes(subject))options.push(subject);
  return <section className={css.sheet} data-paper-sheet="">
    <div className={css.tabs} role="group" aria-label="Notes">
      <label>Subject
        <select value={subject} disabled={busy} onChange={e=>choose(e.target.value,sheet)}>
          <option value="">Choose subject</option>
          {options.map(name=><option key={name}>{name}</option>)}
        </select>
      </label>
      {subject && ['mcq','papers'].map(key=><button key={key} disabled={busy}
        aria-pressed={sheet===key} onClick={()=>choose(subject,key)}>
        {key==='mcq'?'MCQ':'Extended'}
      </button>)}
    </div>
    {syncError && sheet==='papers' && <p role="alert">{syncError}</p>}
    {subject ? <Results saveRef={saveRef} key={sheet+':'+subject} sheet={sheet} subject={subject}
      busy={busy} setBusy={setBusy} dirty={dirty} setDirty={setDirty}
      others={subjectRows(sheets[sheet==='mcq'?'papers':'mcq'].papers,subject)} data={sheets[sheet]} onSaved={data=>setSheets(prev=>({...prev,[sheet]:data}))}/>
      : <p>Choose a subject to see MCQ and Extended papers.</p>}
  </section>;
}

function paperYears(papers){
  const current=new Date().getFullYear();
  const years=new Set(Array.from({length:current-2000+1},(_,i)=>String(current-i)));
  for(const {year} of papers)if(year)years.add(String(year));
  return [...years].sort((a,b)=>Number(b)-Number(a));
}

function Results({saveRef,others,sheet,subject,busy,setBusy,dirty,setDirty,data,onSaved}){
  const mcq=sheet==='mcq';
  const science=!mcq && ['Chemistry','Physics','Bio'].includes(subject);
  const years=paperYears(data.papers);
  const [rows,setRows]=useState(()=>[...subjectRows(data.papers,subject),empty()]);
  const [error,setError]=useState('');
  useEffect(()=>{
    if(!dirty)return;
    const warn=e=>{e.preventDefault();e.returnValue='';};
    const leave=e=>{
      if(e.target.closest('button,a') && !e.target.closest('[data-paper-sheet]') && !confirm('Leave Notes without saving changes?')){
        e.stopPropagation();e.preventDefault();
      }
    };
    window.addEventListener('beforeunload',warn);
    document.addEventListener('click',leave,true);
    return ()=>{window.removeEventListener('beforeunload',warn);document.removeEventListener('click',leave,true)};
  },[dirty]);
  const edits=useRef(0);
  const saving=useRef(false);
  function change(next){
    edits.current++;
    setRows(next);setDirty(true);setError('');
  }
  const duplicate=duplicatePaper(rows);
  const invalid=rows.findIndex(r=>filled(r)&&problem(r));
  const validation=invalid<0?'':'Row '+(invalid+1)+' • '+problem(rows[invalid]);
  async function save(){
    if(!dirty || validation || saving.current)return;
    const version=edits.current;
    saving.current=true;
    setBusy(true);setError('');
    try{
      const papers=mergeSubject(data.papers,subject,rows);
      const saved=await request(sheet,{revision:data.revision,papers,allowDuplicates:!!duplicate});
      onSaved({papers,revision:saved.revision});
      // Keep edits made during the request queued against the new revision.
      if(edits.current===version){setDirty(false);return true;}
    }catch(e){setError(e.message||'Save failed. Please try again.');}
    finally{saving.current=false;setBusy(false);}
  }
  useImperativeHandle(saveRef,()=>save);
  useEffect(()=>{
    if(!dirty || busy || validation || error)return;
    const version=edits.current;
    const timer=setTimeout(()=>{if(version===edits.current)void save();},1000);
    return ()=>clearTimeout(timer);
  },[rows,dirty,busy,validation,error,data.revision]);
  return <section>
    <header><h2>{subject} · {mcq?'MCQ':'Extended'} · Paper details</h2>
      <span role="status">{busy?'Saving…':dirty?(validation||error?'Not saved':'Autosave pending…'):data.revision?'Saved':'New sheet'}</span>
      <button disabled={busy} onClick={()=>setRows([...rows,empty()])}>+ Add {mcq?'MCQ paper':'paper'}</button>
      <button disabled={busy||!dirty||!!validation} onClick={save}>{error?'Retry save':'Save notes'}</button>
    </header>
    {duplicate&&<p role="alert" style={{color:'#ae2525'}}>
      {duplicate.label} appears in rows {duplicate.first} and {duplicate.repeat}. Both rows will be kept. Edit or remove the extra row if needed.
    </p>}
    {(validation||error)&&<p role="alert" style={{color:'#ae2525'}}>{validation||error}</p>}
    <datalist id="paper-status">{['Complete','Complete nahi hai','In progress','Pending'].map(t=><option key={t} value={t}/>)}</datalist>
    <div className={css.scroll} data-notes-grid=""><table>
      <thead><tr><th>#</th>{fields.map(([,t])=><th key={t}>{t}</th>)}<th>Percentage</th><th>{science?'Paper grade':'Grade'}</th>
        {science&&<><th>MCQ / 40 · Grade</th><th>Combined / 160</th><th>Est. grade</th></>}<th>A* gap</th><th></th></tr></thead>
      <tbody>{rows.map((r,i)=>{
        const combined=science?combinedScience(r,subject,others):null;
        return <tr key={i}><td>{i+1}</td>
        {fields.map(([key,title])=>{
          const edit=e=>{
            const updated={...r,subject:'',[key]:e.target.value};
            if(['year','session','total'].includes(key) && updated[key]!==r[key]){
              if((r.combo||r.partner||r.practical) && !confirm('Changing this field clears the A* inputs for this row. Continue?'))return;
              delete updated.combo;delete updated.partner;delete updated.practical;
            }
            if(filled(updated))updated.subject=subject;
            change(rows.map((row,j)=>j===i?updated:row));
          };
          if(key==='year'||key==='session')return <td key={key}>
            <select aria-invalid={duplicate?.repeat===i+1} aria-label={title+' '+(i+1)} value={r[key]??''} onChange={edit}>
              <option value="">Select</option>
              {(key==='year'?years:sessions).map(name=><option key={name} value={name}>{name}</option>)}
            </select>
          </td>;
          const Field=key==='remarks'?'textarea':'input';
          return <td key={key}><Field aria-label={title+' '+(i+1)} value={r[key]}
            placeholder={key==='remarks'?'Weak topics…':''}
            list={key==='status'?'paper-status':undefined}
            inputMode={['marks','total'].includes(key)?'decimal':'text'}
            maxLength={2000}
            onChange={edit}/></td>
        })}
        <td><strong>{problem(r)?'—':percent(r)}</strong></td>
        <Grade row={r} subject={subject} mcq={mcq}/>
        {science&&<>
          <td>{combined.ambiguous?'Multiple matches':combined.marks!=null?
            <>{combined.marks} · <Grade inline mcq subject={subject}
              row={{...empty(),subject,year:r.year,session:r.session,marks:combined.marks,total:'40'}}/> <small>{combined.auto?'Saved':'Manual'}</small></>:r.year&&r.session?'No matching MCQ':'—'}</td>
          <td>{combined.score!=null?<strong>{combined.score} ({(combined.score/1.6).toFixed(2)}%)</strong>:'—'}</td>
          <td><strong>{combined.grade||'—'}</strong>{combined.provisional&&<small> Provisional</small>}</td>
        </>}
        <StarCell combined={combined} row={r} subject={subject} mcq={mcq} busy={false}
          others={subject==='Maths'?rows.filter((_,j)=>j!==i):others}
          update={values=>change(rows.map((item,j)=>j===i?{...item,...values}:item))}/>
        <td><button disabled={busy} onClick={()=>{
          if(!filled(r)||confirm('Remove row '+(i+1)+'?'))change(rows.length===1?[empty()]:rows.filter((_,j)=>i!==j));
        }}>Remove</button></td>
      </tr>})}</tbody>
    </table></div>
    {science?<p>MCQ marks match the subject, year and exam session. Blank totals use 40 for MCQ and 80 for Extended in the estimate. Unfinished papers are provisional. The estimated grade compares MCQ × 1.5 + Extended × 1.25 with the weighted paper thresholds. A/B means variants differ. Add Practical / ATP in A* gap for the full estimate out of 200.</p>:<p>Open A* gap for the combined estimate out of 200. A range covers different paper combinations. A single matching saved score is used unless you enter your own.</p>}
    <p>Cambridge IGCSE component grades · {codes[subject]} · A is the highest paper grade. A/B means the grade varies by paper code. Click a grade for thresholds. N/A means no matching table or paper.</p>
  </section>;
}
