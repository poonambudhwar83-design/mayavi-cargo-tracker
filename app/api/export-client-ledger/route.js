import {randomUUID} from 'node:crypto';
import {neon} from '@neondatabase/serverless';
import {readSession} from '../../../lib/mayaviAuth.js';
import {ledgerAwb,validLedgerDate,validReceiptAmount} from '../../../lib/importClientLedger.js';
import {exportClientKey,clientName,validOpening,validEiciAmount,exportLedgers,gst} from '../../../lib/exportClientLedger.js';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private'}});
const session=request=>{const user=readSession(request);return user?.role==='admin'?user:null;};
function db(){
  const url=process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED||'';
  if(!url)throw Error('Mayavi shared database is not configured.');
  return neon(url);
}
async function ensure(sql){
  await sql`CREATE TABLE IF NOT EXISTS mayavi_export_client_eici(
    awb VARCHAR(11) PRIMARY KEY,amount NUMERIC(16,2) NOT NULL CHECK(amount>=0),
    updated_by TEXT NOT NULL DEFAULT '',updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`;

  await sql`CREATE TABLE IF NOT EXISTS mayavi_export_openings(
    client_key TEXT PRIMARY KEY,account NUMERIC(16,2) NOT NULL,cash NUMERIC(16,2) NOT NULL,
    updated_by TEXT NOT NULL,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`;
  await sql`CREATE TABLE IF NOT EXISTS mayavi_export_payments(
    id UUID PRIMARY KEY,client_key TEXT NOT NULL,payment_date DATE NOT NULL,
    mode TEXT NOT NULL CHECK(mode IN ('ACCOUNT','CASH')),amount NUMERIC(16,2) NOT NULL CHECK(amount>0),
    remarks TEXT NOT NULL,created_by TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`;
  await sql`CREATE TABLE IF NOT EXISTS mayavi_export_client_receipts(
    id UUID PRIMARY KEY,awb VARCHAR(11) NOT NULL,
    payment_date DATE NOT NULL,mode TEXT NOT NULL CHECK(mode IN ('ACCOUNT','CASH')),
    amount NUMERIC(16,2) NOT NULL CHECK(amount>0),remarks TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`;
  await sql`CREATE INDEX IF NOT EXISTS mayavi_export_receipts_awb_date
    ON mayavi_export_client_receipts(awb,payment_date DESC)`;
}
async function exportMaster(sql,awb){
  const found=await sql`SELECT awb,data FROM mayavi_shipments WHERE awb=${awb}
    AND UPPER(COALESCE(data->>'shipmentType',''))='EXPORT' LIMIT 1`;
  return found[0]||null;
}
export async function GET(request){
  if(!session(request))return reply({ok:false,error:'Admin authorization required.'},403);
  try{
    const sql=db();await ensure(sql);
    const [shipments,eici,openings,receipts]=await Promise.all([
      sql`SELECT awb,data FROM mayavi_shipments WHERE UPPER(data->>'shipmentType')='EXPORT' ORDER BY updated_at DESC`,
      sql`SELECT awb,amount FROM mayavi_export_client_eici`,
      sql`SELECT client_key,account,cash FROM mayavi_export_openings`,
      sql`SELECT id,awb,NULL AS client_key,to_char(payment_date,'YYYY-MM-DD') AS payment_date,mode,amount,remarks
          FROM mayavi_export_client_receipts UNION ALL
          SELECT id,NULL,client_key,to_char(payment_date,'YYYY-MM-DD'),mode,amount,remarks FROM mayavi_export_payments`
    ]);
    return reply({ok:true,clients:exportLedgers(shipments,eici,openings,receipts)});
  }catch{return reply({ok:false,error:'Export ledgers unavailable.'},503);}
}
async function knownClient(sql,key){
  if(!key)return false;
  const rows=await sql`SELECT DISTINCT data->>'clientName' AS "clientName",data->>'client' AS client
    FROM mayavi_shipments WHERE UPPER(data->>'shipmentType')='EXPORT'
    UNION SELECT client_key,NULL FROM mayavi_export_openings
    UNION SELECT client_key,NULL FROM mayavi_export_payments`;
  return rows.some(r=>exportClientKey(clientName(r))===key);
}
export async function PATCH(request){
  const admin=session(request);
  if(!admin)return reply({ok:false,error:'Admin authorization required.'},403);
  try{
    const body=await request.json().catch(()=>({})),sql=db();
    await ensure(sql);
    if(body.action==='BILL'){
      const rows=Array.isArray(body.rows)?body.rows.map(r=>({awb:ledgerAwb(r?.awb),amount:validEiciAmount(r?.amount)})):[];
      if(!rows.length||rows.length>2000||new Set(rows.map(r=>r.awb)).size!==rows.length||rows.some(r=>!r.awb||r.amount===null))
        return reply({ok:false,error:'Verify the MAWBs and pre-tax amounts.'},400);
      const inserted=await sql`INSERT INTO mayavi_export_client_eici(awb,amount,updated_by)
        SELECT b.awb,b.amount,${admin.username}
        FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS b(awb text,amount numeric)
        WHERE EXISTS (SELECT 1 FROM mayavi_shipments s WHERE s.awb=b.awb AND UPPER(s.data->>'shipmentType')='EXPORT')
        ON CONFLICT(awb) DO NOTHING RETURNING awb`;
      return reply({ok:true,saved:inserted.length});
    }
    if(body.action==='EICI'){
      const awb=ledgerAwb(body.awb);
      const value=validEiciAmount(body.amount);
      if(!awb||value===null)return reply({ok:false,error:'Enter a valid MAWB and non-negative EICI amount (max 2 decimals).'},400);
      if(!await exportMaster(sql,awb))return reply({ok:false,error:'Export MAWB not found.'},404);
      await sql`INSERT INTO mayavi_export_client_eici(awb,amount,updated_by)
        VALUES(${awb},${value},${admin.username})
        ON CONFLICT(awb) DO UPDATE SET amount=EXCLUDED.amount,
        updated_at=NOW(),updated_by=EXCLUDED.updated_by`;
      return reply({ok:true,awb,eiciAmount:value,eiciGst:gst(value)});
    }
    if(body.action==='OPENING'){
      const key=exportClientKey(body.clientKey),account=validOpening(body.account),cash=validOpening(body.cash);
      if(account===null||cash===null||!await knownClient(sql,key))
        return reply({ok:false,error:'Check the client and opening amounts.'},400);
      await sql`INSERT INTO mayavi_export_openings(client_key,account,cash,updated_by)
        VALUES(${key},${account},${cash},${admin.username})
        ON CONFLICT(client_key) DO UPDATE SET account=EXCLUDED.account,cash=EXCLUDED.cash,
        updated_at=NOW(),updated_by=EXCLUDED.updated_by`;
      return reply({ok:true});
    }
    return reply({ok:false,error:'Unsupported Export ledger update.'},400);
  }catch(error){return reply({ok:false,error:error?.message||'Unable to save Export ledger changes.'},503);}
}
export async function POST(request){
  const admin=session(request);
  if(!admin)return reply({ok:false,error:'Admin authorization required.'},403);
  try{
    const body=await request.json().catch(()=>({}));
    const key=exportClientKey(body.clientKey),date=String(body.date||'').trim();
    const mode=String(body.mode||'').toUpperCase(),amount=validReceiptAmount(body.amount);
    const remarks=String(body.remarks||'').trim().slice(0,500);
    if(!key||!validLedgerDate(date)||!['ACCOUNT','CASH'].includes(mode)||amount===null)
      return reply({ok:false,error:'Enter a valid client, payment date, Account/Cash mode and positive payment amount.'},400);
    const sql=db();await ensure(sql);
    if(!await knownClient(sql,key))return reply({ok:false,error:'Unknown client.'},400);
    const proposed=String(body.clientRequestId||'');
    const id=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(proposed)?proposed:randomUUID();
    await sql`INSERT INTO mayavi_export_payments
      (id,client_key,payment_date,mode,amount,remarks,created_by)
      VALUES(${id}::uuid,${key},${date}::date,${mode},${amount},${remarks},${admin.username})
      ON CONFLICT(id) DO NOTHING`;
    const result=await sql`SELECT id,client_key,to_char(payment_date,'YYYY-MM-DD') AS payment_date,mode,
      amount,remarks,created_by,created_at FROM mayavi_export_payments WHERE id=${id}::uuid LIMIT 1`;
    const saved=result[0];
    if(!saved||saved.client_key!==key||String(saved.payment_date)!==date||
      saved.mode!==mode||Number(saved.amount)!==amount||saved.remarks!==remarks)
      return reply({ok:false,error:'Payment request ID already used. Refresh and retry safely.'},409);
    return reply({ok:true,id,verifiedInDatabase:true},201);
  }catch(error){return reply({ok:false,error:error?.message||'Unable to save Export receipt.'},503);}
}
export async function DELETE(request){
  if(!session(request))return reply({ok:false,error:'Admin authorization required.'},403);
  try{
    const id=String(new URL(request.url).searchParams.get('id')||'');
    if(!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(id))return reply({ok:false,error:'Invalid payment ID.'},400);
    const sql=db();await ensure(sql);
    const rows=new URL(request.url).searchParams.get("legacy")==="1" ? await sql`DELETE FROM mayavi_export_client_receipts WHERE id=${id}::uuid RETURNING id,amount` : await sql`DELETE FROM mayavi_export_payments WHERE id=${id}::uuid RETURNING id,amount`;
    if(!rows.length)return reply({ok:false,error:'Payment not found.'},404);
    return reply({ok:true,deletedId:String(rows[0].id),reversedAmount:Number(rows[0].amount)});
  }catch(error){return reply({ok:false,error:error?.message||'Unable to reverse Export receipt.'},503);}
}
