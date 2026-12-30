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
