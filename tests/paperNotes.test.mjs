import test from 'node:test';
import assert from 'node:assert/strict';
import {empty,percent,summary,problem} from '../lib/paperNotes.mjs';

test('Weighted results separate years, incomplete entries and zero marks',()=>{
 const a={...empty(),subject:'Math',year:'2024',marks:'40',total:'50'};
 const years=summary([a,{...a,marks:'50',total:'100',status:'Complete'},
  {...a,status:'Complete nahi hai'},{...a,marks:''},{...a,year:'2023',marks:'0'}]);
 assert.equal(percent(a),'80.00%');
 assert.equal(percent(years[0]),'60.00%');
 assert.equal(years[0].graded,2);
 assert.equal(years[0].count,4);
 assert.equal(percent(years[1]),'0.00%');
 assert.ok(problem({...a,total:'0'}));
 assert.ok(problem({...a,marks:'51'}));
 assert.equal(percent(summary([{...a,status:'Pending'}])[0]),'—');
});

test('Old papers and all three exam sessions share a yearly total',()=>{
 const old={subject:'Chemistry',year:'2020',marks:'40',total:'50',status:'',remarks:''};
 const papers=[old,...['Feb/March','May/June','Oct/Nov'].map(session=>({...old,session}))];
 for(const row of papers) assert.equal(problem(row),undefined);
 assert.ok(problem({...old,session:'May'}));
 assert.deepEqual(summary(papers),[{year:'2020',count:4,graded:4,marks:160,total:200}]);
});

import {subjectOptions,subjectRows,mergeSubject} from '../lib/paperNotes.mjs';
test('Subject views preserve older records and isolate totals and deletes',()=>{
 const physics={...empty(),subject:'Physics',year:'2020',marks:'20',total:'50'};
 const chem={...physics,subject:' CHEMISTRY ',marks:'45'};
 const rows=[physics,chem];
 assert.deepEqual(subjectOptions([...rows,{subject:'Biology'},{subject:'Math'},{subject:'English'}]),['Physics','Chemistry','Bio','Maths','English']);
 assert.equal(percent(summary(subjectRows(rows,'Chemistry'))[0]),'90.00%');
 assert.deepEqual(mergeSubject(rows,'Chemistry',[empty()]),[physics]);
 const edited=mergeSubject(rows,'Chemistry',[{...chem,marks:'35'},empty()]);
 assert.equal(percent(summary(subjectRows(edited,'Chemistry'))[0]),'70.00%');
 assert.deepEqual(subjectRows(edited,'Physics'),[physics]);
});

import {componentGrade} from '../lib/componentGrade.mjs';
test('Cambridge component boundaries and ambiguous variants',()=>{
 const r={...empty(),subject:'Chemistry',session:'Oct/Nov',year:'2022',total:'80',marks:'48'};
 const grade=(changes={},mcq=false)=>componentGrade({...r,...changes},r.subject,mcq).label;
 assert.equal(grade(),'A/B');
 assert.equal(grade({marks:'49'}),'A');
 assert.equal(grade({marks:'0'}),'U');
 assert.equal(grade({marks:''}),'—');
 assert.equal(grade({total:'40',marks:'26'},true),'A/B');
 assert.equal(grade({total:'40',marks:'26'}),'N/A');
 assert.equal(grade({year:'2099'}),'N/A');
});

import {starGap} from '../lib/starGap.mjs';
test('Combined A* gaps use matching papers, weighting and option-specific cutoffs',()=>{
 const r={...empty(),subject:'Chemistry',session:'Oct/Nov',year:'2021',total:'80',marks:'55'};
 const mc={...r,total:'40',marks:'26'};
 const result=(fields={},others=[mc])=>starGap({...r,...fields},r.subject,false,others);
 assert.equal(result().label,'Add marks');
 assert.equal(result({practical:'28'}).label,'0.25–6.25 short');
 assert.equal(result({practical:'28',combo:'22,42,62'}).label,'2.25 short');
 assert.equal(result({practical:'35'}).label,'A* reached');
 assert.equal(result({practical:'28'},[mc,mc]).label,'Add marks');
 assert.equal(result({practical:'28'},[{...mc,year:'2020'}]).label,'Add marks');
 assert.equal(result({practical:'28',status:'Pending'}).label,'Pending');
 assert.equal(starGap(mc,r.subject,true,[{...r,practical:'28',combo:'22,42,62'}]).label,'2.25 short');
 assert.equal(starGap({...r,year:'2025',session:'Feb/March',total:'100',marks:'90',partner:'85'},'Maths',false).label,'5 short');
 assert.ok(problem({...r,practical:'41'}));
});

import {duplicatePaper} from '../lib/paperNotes.mjs';
test('Year and session are unique within a subject and sheet',()=>{
 const a={...empty(),subject:'Bio',year:'2025',session:'May/June'};
 const b={...a,subject:' Biology ',marks:'25',remarks:'changed'};
 assert.deepEqual(duplicatePaper([a,empty(),b],[a]),{first:1,repeat:3,label:'Bio 2025 May/June'});
 assert.equal(duplicatePaper([a,{...a,subject:'Physics'},{...a,year:'2024'},{...a,session:'Oct/Nov'}]),undefined);
 assert.equal(duplicatePaper([b],[a]),undefined);
 assert.equal(duplicatePaper([{...a,session:''},{...a,session:undefined}]),undefined);
 assert.equal(duplicatePaper([a,b],[a,b]),undefined);
 assert.equal(duplicatePaper([a,b,a],[a,b]).repeat,3);
 assert.ok(duplicatePaper([a,b],[a,{...b,year:'2024'}]));
});
