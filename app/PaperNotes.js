'use client';
import {useEffect,useState} from 'react';
import {subjectOptions,subjectRows,mergeSubject,sessions,columns,empty,filled,problem,percent,summary} from '../lib/paperNotes.mjs';
import css from './PaperNotes.module.css';

async function request(sheet,body){
  const res=await fetch('/api/paper-notes?sheet='+sheet,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
  const result=await res.json();
  if(!res.ok)throw Error(result.error||'Please try again');
  return result;
}

const fields=Object.entries(columns).filter(([key])=>key!=='subject');

export default function PaperNotes(){
  const [sheet,setSheet]=useState('mcq');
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
  function choose(nextSubject,nextSheet){
    if(subject===nextSubject && sheet===nextSheet)return;
    if(dirty && !confirm('Discard unsaved changes to '+subject+' '+(sheet==='mcq'?'MCQ':'Extended')+'?'))return;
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
    {subject ? <Results key={sheet+':'+subject} sheet={sheet} subject={subject}
      busy={busy} setBusy={setBusy} dirty={dirty} setDirty={setDirty}
      data={sheets[sheet]} onSaved={data=>setSheets({...sheets,[sheet]:data})}/>
      : <p>Choose a subject to see MCQ and Extended papers.</p>}
  </section>;
}

function Results({sheet,subject,busy,setBusy,dirty,setDirty,data,onSaved}){
  const mcq=sheet==='mcq';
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
  function change(next){setRows(next);setDirty(true);setError('');}
  async function save(){
    const i=rows.findIndex(r=>filled(r)&&problem(r));
    if(i>=0){setError('Row '+(i+1)+' • '+problem(rows[i]));return;}
    setBusy(true);
    try{
      const papers=mergeSubject(data.papers,subject,rows);
      const saved=await request(sheet,{revision:data.revision,papers});
      onSaved({papers,revision:saved.revision});setDirty(false);
    }catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  const years=summary(rows);
  return <section>
    <header><h2>{subject} · {mcq?'MCQ':'Extended'} results</h2>
      <span role="status">{busy?'Saving…':dirty?'Unsaved changes':data.revision?'Saved':'New sheet'}</span>
      <button disabled={busy} onClick={()=>setRows([...rows,empty()])}>+ Add {mcq?'MCQ paper':'paper'}</button>
      <button disabled={busy||!dirty} onClick={save}>Save notes</button>
    </header>
    {error&&<p role="alert" style={{color:'#ae2525'}}>{error}</p>}
    <h3>Year-wise {mcq?'MCQ ':''}results</h3>
    <p>Enter both marks and leave Status blank or use Complete, Completed, Done, Finished, पूरा or पूर्ण to count a paper. Other statuses stay pending.</p>
    <div className={css.scroll}><table>
      <thead><tr>{['Year','Papers','Counted','Pending','Marks obtained','Total marks','Percentage'].map(t=><th key={t}>{t}</th>)}</tr></thead>
      <tbody>{years.map(y=><tr key={y.year}><td>{y.year}</td><td>{y.count}</td><td>{y.graded}</td><td>{y.count-y.graded}</td><td>{y.marks}</td><td>{y.total}</td><td><strong>{percent(y)}</strong></td></tr>)}
      {!years.length&&<tr><td colSpan={7}>Enter a paper year below to start.</td></tr>}</tbody>
    </table></div>
    <h3>{mcq?'MCQ paper':'Paper'} details</h3>
    <datalist id="paper-status">{['Complete','Complete nahi hai','In progress','Pending'].map(t=><option key={t} value={t}/>)}</datalist>
    <div className={css.scroll}><table>
      <thead><tr><th>#</th>{fields.map(([,t])=><th key={t}>{t}</th>)}<th>Percentage</th><th></th></tr></thead>
      <tbody>{rows.map((r,i)=><tr key={i}><td>{i+1}</td>
        {fields.map(([key,title])=>{
          const edit=e=>{
            const updated={...r,subject:'',[key]:e.target.value};
            if(filled(updated))updated.subject=subject;
            change(rows.map((row,j)=>j===i?updated:row));
          };
          if(key==='session')return <td key={key}>
            <select aria-label={title+' '+(i+1)} disabled={busy} value={r.session??''} onChange={edit}>
              <option value="">Select</option>
              {sessions.map(name=><option key={name} value={name}>{name}</option>)}
            </select>
          </td>;
          const Field=key==='remarks'?'textarea':'input';
          return <td key={key}><Field aria-label={title+' '+(i+1)} disabled={busy} value={r[key]}
            placeholder={key==='remarks'?'Weak topics…':key==='year'?'YYYY':''}
            list={key==='status'?'paper-status':undefined}
            inputMode={key==='year'?'numeric':['marks','total'].includes(key)?'decimal':'text'}
            maxLength={key==='year'?4:2000}
            onChange={edit}/></td>
        })}
        <td><strong>{problem(r)?'—':percent(r)}</strong></td>
        <td><button disabled={busy} onClick={()=>{
          if(!filled(r)||confirm('Remove row '+(i+1)+'?'))change(rows.length===1?[empty()]:rows.filter((_,j)=>i!==j));
        }}>Remove</button></td>
      </tr>)}</tbody>
    </table></div>
  </section>;
}
