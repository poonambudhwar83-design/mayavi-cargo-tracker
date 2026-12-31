import assert from 'node:assert/strict'
import {combinedScience,starGap} from '../lib/starGap.mjs'
import {empty} from '../lib/paperNotes.mjs'
const r={...empty(),subject:'Chemistry',year:'2022',session:'Oct/Nov',marks:'67',total:'80',status:'Complete'}
const m={...r,total:'40',marks:'32'}
const pair=(others,row=r)=>combinedScience(row,'Chemistry',others)
assert.deepEqual(pair([m]),{marks:'32',auto:true,score:131.75,grade:'A'})
for(const diff of [{year:'2020'},{session:'May/June'},{subject:'Physics'},{marks:''},{total:'80'}])assert.deepEqual(pair([{...m,...diff}]),{})
assert.equal(pair([m,m]).ambiguous,true)
assert.equal(pair([{...m,marks:'0'}]).score,83.75)
assert.notEqual(pair([{...m,marks:'0'}]).grade,'A')
assert.equal(pair([m],{...r,partner:'12'}).marks,'32')
assert.equal(pair([],{...r,partner:'12'}).marks,'12')
assert.equal(starGap({...r,practical:'30'},'Chemistry',false,[m]).score,161.75)
assert.equal(pair([m],{...r,marks:'55'}).score,116.75)
assert.equal(pair([m],{...r,total:''}).marks,'32')


assert.equal(pair([{...m,status:'Pending'}]).provisional,true)
assert.equal(pair([{...m,status:'Pending'}]).score,131.75)
assert.equal(pair([{...m,total:''}],{...r,total:''}).score,131.75)
assert.equal(pair([{...m,total:'',marks:'41'}]).marks,undefined)
assert.equal(pair([{...m,session:''}]).marks,undefined)
assert.equal(pair([{...m,combo:'21,41,51'}],{...r,combo:'22,42,52'}).marks,undefined)
assert.equal(starGap({...r,practical:'30'},'Chemistry',false,[{...m,total:''}]).score,161.75)
