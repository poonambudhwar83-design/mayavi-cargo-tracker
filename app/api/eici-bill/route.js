import {readSession} from '../../../lib/mayaviAuth.js';
import {readBill} from '../../../lib/eiciBill.mjs';
export const runtime='nodejs';
export async function POST(request){
  const reply=(data,status)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
  if(readSession(request)?.role!=='admin')return reply({error:'Admin login required.'},403);
  if(Number(request.headers.get('content-length'))>4200000)return reply({error:'Maximum bill size is 4 MB.'},413);
  try{
    const file=(await request.formData()).get('bill');
    if(!file?.name?.toLowerCase().endsWith('.pdf')||file.size>4000000)return reply({error:'Select a PDF up to 4 MB.'},400);
    return reply(await readBill(await file.arrayBuffer()),200);
  }catch(error){
    if(error.message==='EICI invoice or weight mismatch')return reply({error:'Check invoice number, rates, tax and annexure weight. No charges were saved.'},400);
    return reply({error:'Use an unlocked, text-based PDF of up to 60 pages or enter EICI manually.'},400);
  }
}
