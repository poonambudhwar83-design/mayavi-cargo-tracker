'use client';
import {useEffect,useState} from 'react';
import {sessions,columns,empty,filled,problem,percent,summary} from '../lib/paperNotes.mjs';
import css from './PaperNotes.module.css';

async function request(sheet,body){
  const res=await fetch('/api/paper-notes?sheet='+sheet,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
  const result=await res.json();
  if(!res.ok)throw Error(result.error||'Please try again');
  return result;
}

export default function PaperNotes(){
  const [sheet,setSheet]=useState('papers');
  const [busy,setBusy]=useState(false);
  return <section className={css.sheet}>
    <div className={css.tabs} role="group" aria-label="Notes">
      {['papers','mcq'].map(key=><button key={key} disabled={busy}
        aria-pressed={sheet===key} onClick={()=>setSheet(key)}>
        {key==='mcq'?'MCQ':'Papers'}
      </button>)}
    </div>
    <Results key={sheet} sheet={sheet} busy={busy} setBusy={setBusy}/>
  </section>;
}

function Results({sheet,busy,setBusy}){
  const mcq=sheet==='mcq';
  const [rows,setRows]=useState([]);
  const [revision,setRevision]=useState(null);
  const [dirty,setDirty]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    request(sheet).then(({papers,revision})=>{
      if(active){setRows([...papers,empty()]);setRevision(revision);}
    }).catch(e=>setError(e.message));
    return ()=>{active=false};
  },[sheet]);
  useEffect(()=>{
    if(!dirty)return;
    const warn=e=>{e.preventDefault();e.returnValue='';};
    const leave=e=>{
      if(e.target.closest('button,a') && !e.target.closest('[data-paper-sheet],.'+css.tabs+' button[aria-pressed="true"]') && !confirm('Leave Notes without saving changes?')){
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
      const saved=await request(sheet,{revision,papers:rows.filter(filled)});
      setRevision(saved.revision);setDirty(false);
    }catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  if(revision===null)return <p role="status">{error||'Loading notes…'}</p>;
  const years=summary(rows);
  return <section data-paper-sheet="">
    <header><h2>Notes · {mcq?'MCQ':'Paper'} results</h2>
      <span role="status">{busy?'Saving…':dirty?'Unsaved changes':revision?'Saved':'New sheet'}</span>
      <button disabled={busy} onClick={()=>setRows([...rows,empty()])}>+ Add {mcq?'MCQ paper':'paper'}</button>
      <button disabled={busy||!dirty} onClick={save}>Save notes</button>
    </header>
    {error&&<p role="alert" style={{color:'#ae2525'}}>{error}</p>}
    <h3>Year-wise {mcq?'MCQ ':''}results</h3>
    <p>Enter both marks and leave Status blank or use Complete, Completed, Done, Finished, पूरा or पूर्ण to count a paper. Other statuses stay pending.</p>
    <div className={css.scroll}><table>
      <thead><tr>{['Year','Papers','Counted','Pending','Marks obtained','Total marks','Percentage'].map(t=><th key={t}>{t}</th>)}</tr></thead>
      <tbody>{years.map(y=><tr key={y.year}><td>{y.year}</td><td>{y.count}</td><td>{y.graded}</td><td>{y.count-y.graded}</td><td>{y.marks}</td><td>{y.total}</td><td><strong>{percent(y)}</strong></td></tr>)}
      {!years.length&&<tr><td colSpan={7}>Enter a subject and year below to start.</td></tr>}</tbody>
    </table></div>
    <h3>{mcq?'MCQ paper':'Paper'} details</h3>
    <datalist id="paper-status">{['Complete','Complete nahi hai','In progress','Pending'].map(t=><option key={t} value={t}/>)}</datalist>
    <div className={css.scroll}><table>
      <thead><tr><th>#</th>{Object.values(columns).map(t=><th key={t}>{t}</th>)}<th>Percentage</th><th></th></tr></thead>
      <tbody>{rows.map((r,i)=><tr key={i}><td>{i+1}</td>
        {Object.entries(columns).map(([key,title])=>{
          const edit=e=>change(rows.map((row,j)=>j===i?{...row,[key]:e.target.value}:row));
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
