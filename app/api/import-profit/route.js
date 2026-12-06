import { neon } from '@neondatabase/serverless';
import { readSession } from '../../../lib/mayaviAuth.js';
import { masterKg, partKg } from '../../../lib/arrivalWeights.js';
import { selectedProfitMonth, profitMonths, currentProfitMonth } from '../../../lib/profitPeriod.js';
import { selectImportProfitRows, physicalImportProfitRows } from '../../../lib/importProfitPhysicalRows.js';
import { consolidatedEmiratesMovement, emiratesPartFinancials } from '../../../lib/emiratesUnifiedView.js';

export const runtime='nodejs';
export const dynamic='force-dynamic';

// Kept separate from mayavi_shipments so airline/cron refreshes cannot change
// duty and rate entered by the admin.
function sqlClient(){
  const url=process.env.DATABASE_URL||process.env.POSTGRES_URL||
    process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED||'';
  if(!url)throw new Error('Shared database is not configured.');
  return neon(url);
}
function adminOnly(request){
  const session=readSession(request);
  return session?.role==='admin'?session:null;
}
function awbDigits(value=''){
  const digits=String(value??'').replace(/\D/g,'');
  return digits.length===11?digits:'';
}
function numericPart(value){
  const text=String(value??'').replace(/,/g,'').trim();
  const reference=text.includes('/')?text.split('/').at(-1):text;
  const number=reference.includes('+')?reference.split('+').reduce((sum,p)=>sum+Number(p),0):Number(reference);
  const numeric=/^\d+(?:\.\d+)?(?:\+\d+(?:\.\d+)?)*$/.test(reference)?number:NaN;
  return Number.isFinite(numeric)&&numeric>0?numeric:null;
}
function uniqueParts(record={}){
  const seen=new Set();
  return (Array.isArray(record.partShipments)?record.partShipments:[]).filter(part=>{
    if(!part||part._saudiaPendingVirtual===true)return false;
    const key=String(part.partKey||part.partId||'').trim()||[
      String(part.flightNo||'').trim(),String(part.flightDate||part.departureDate||'').trim(),
      String(part.pieces||part.bags||'').trim(),String(part.weight||'').trim()
    ].join('|');
    if(seen.has(key))return false;
    seen.add(key);
    return true;
  });
}
function totalWeight(record={}){
  // The master AWB total is authoritative, never a single movement's numerator.
  const primary=masterKg(record);
  if(primary!==null)return primary;
  const parts=uniqueParts(record);
  const sum=parts.reduce((total,part)=>total+(partKg(part.weight)||0),0);
  return sum>0?sum:null;
}
function totalBags(record={}){
  for(const field of ['totalPieces','masterPieces','totalBags','masterBags','bags','pieces']){
    const value=numericPart(record[field]);
    if(value!==null)return value;
  }
  const parts=uniqueParts(record);
  const sum=parts.reduce((total,part)=>total+(numericPart(String(part.pieces||part.bags||'').split('/')[0])||0),0);
  return sum>0?sum:null;
}
function normalizeGoods(value=''){
  const category=String(value||'').trim().toUpperCase();
  return ['HH','PROTEIN','CLOTHES','BATTERY','SWITCH'].includes(category)?category:'';
}
function inferGoods(value=''){
  const raw=String(value||'').toUpperCase();
  if(/\bPROTEIN\b|\bWHEY\b/.test(raw))return 'PROTEIN';
  if(/\bCLOTH(?:ES|ING)?\b|\bGARMENTS?\b|\bAPPAREL\b/.test(raw))return 'CLOTHES';
  if(/\bHH\b|\bHOUSE\s*HOLD\b|\bHOUSEHOLD\b/.test(raw))return 'HH';
  if(/\bBATTER(?:Y|IES)\b/.test(raw))return 'BATTERY';
  if(/\bSWITCH(?:ES)?\b/.test(raw))return 'SWITCH';
  return '';
}
function numberField(value){
  if(value===null||value===undefined||String(value).trim()==='')return null;
  const clean=String(value).replace(/,/g,'').trim();
  if(!/^\d+(?:\.\d{1,4})?$/.test(clean))throw new Error('Enter a valid non-negative amount (up to 4 decimal places).');
  const number=Number(clean);
  if(!Number.isFinite(number)||number>999999999999)throw new Error('Amount is out of range.');
  return number;
}
async function ensureStore(sql){
  await sql`CREATE TABLE IF NOT EXISTS mayavi_import_profit (
    awb VARCHAR(11) PRIMARY KEY,
    total_duty NUMERIC(16,2),
    rate NUMERIC(16,4),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by TEXT NOT NULL DEFAULT '',
    goods_category TEXT,
    goods_charge_override NUMERIC(16,2),
    driver_expense NUMERIC(16,2),
    excess_weight NUMERIC(16,4)
  )`;
  await sql`ALTER TABLE mayavi_import_profit ADD COLUMN IF NOT EXISTS goods_category TEXT`;
  await sql`ALTER TABLE mayavi_import_profit ADD COLUMN IF NOT EXISTS goods_charge_override NUMERIC(16,2)`;
  await sql`ALTER TABLE mayavi_import_profit ADD COLUMN IF NOT EXISTS driver_expense NUMERIC(16,2)`;
  await sql`ALTER TABLE mayavi_import_profit ADD COLUMN IF NOT EXISTS excess_weight NUMERIC(16,4)`;
  // Separate per-movement Duty without deleting existing master financials.
  await sql`CREATE TABLE IF NOT EXISTS mayavi_import_profit_part_duty (
    awb VARCHAR(11) NOT NULL,
    part_key TEXT NOT NULL,
    total_duty NUMERIC(16,2),
    excess_weight NUMERIC(16,4),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (awb,part_key)
  )`;
  await sql`ALTER TABLE mayavi_import_profit_part_duty ADD COLUMN IF NOT EXISTS excess_weight NUMERIC(16,4)`;
}
export async function GET(request){
  if(!adminOnly(request))return Response.json({ok:false,error:'Admin authorization required.'},{status:403});
  const params=new URL(request.url).searchParams;
  const month=selectedProfitMonth(params.get('month'));
  const showEmiratesParts=params.get('emiratesParts')==='1';
  if(!month)return Response.json({ok:false,error:'Profit sheets start from October 2026. Choose a valid month.'},{status:400});
  try{
    const sql=sqlClient();
    await ensureStore(sql);
    const [shipments,profit,partDuties]=await Promise.all([
      sql`SELECT awb,data FROM mayavi_shipments
          WHERE COALESCE(data->>'shipmentType','IMPORT')='IMPORT'
          ORDER BY updated_at DESC`,
      sql`SELECT awb,total_duty,rate,goods_category,goods_charge_override,driver_expense,excess_weight FROM mayavi_import_profit`,
      sql`SELECT awb,part_key,total_duty,excess_weight FROM mayavi_import_profit_part_duty`
    ]);
    const saved=new Map(profit.map(row=>[awbDigits(row.awb),row]));
    const savedPartDuty=new Map(partDuties.map(row=>[awbDigits(row.awb)+'|'+row.part_key,row]));
    const seen=new Set();
    const rows=[];
    for(const shipment of shipments){
      const awb=awbDigits(shipment.awb);
      if(!awb||seen.has(awb))continue;
      seen.add(awb);
      const data=shipment.data||{};
      // The Import tracker expands real physical parts before dividing them
      // between Active and Customs Cleared. Use the same physical-row counts
      // here; one master MAWB may legitimately occupy several profit rows.
      const consolidated=!showEmiratesParts?consolidatedEmiratesMovement(data,awb):null;
      const historical=!showEmiratesParts&&awb.startsWith('176')&&data.emiratesFullMasterArrival===true&&data.arrivalIsActual===true&&Array.isArray(data.emiratesHistoricalParts)&&data.emiratesHistoricalParts.length>=2?data.emiratesHistoricalParts:null;
      const financial=saved.get(awb)||{};
      const sourceParts=consolidated?data.partShipments:historical;
      const merged=sourceParts?emiratesPartFinancials(awb,sourceParts,financial,partDuties):null;
      const projected=consolidated&&merged?{...consolidated,partShipments:[]}:data;
      // Source view is deliberately available for auditing/editing original part duty.
      const physicalRows=projected===data?selectImportProfitRows(data,awb,month,currentProfitMonth()):selectImportProfitRows(projected,awb,month,currentProfitMonth());
      if(!physicalRows.length)continue;
      const base={
        mawb:awb.slice(0,3)+'-'+awb.slice(3),
        clientName:data.clientName||data.client||'',
        origin:String(data.origin||''),
        totalDuty:financial.total_duty===null||financial.total_duty===undefined?'':String(financial.total_duty),
        rate:financial.rate===null||financial.rate===undefined?'':String(financial.rate),
        goodsChargeOverride:financial.goods_charge_override===null||financial.goods_charge_override===undefined?'':String(financial.goods_charge_override),
        driverExpense:financial.driver_expense===null||financial.driver_expense===undefined?'2600':String(financial.driver_expense),
        goodsDescription:String(data.goodsDescription||data.goods_description||''),
        goodsCategory:financial.goods_category===null||financial.goods_category===undefined
          ?inferGoods(data.goodsDescription||data.goods_description||'')
          :normalizeGoods(financial.goods_category),
        enteredAt:data.enteredAt||''
      };
      for(const physical of physicalRows){
        const isPart=physical.rowKey!==awb;
        const part=isPart?savedPartDuty.get(awb+'|'+physical.rowKey):null;
        const mergedRow=!isPart&&merged;
        const duty=mergedRow?merged.duty:isPart?part?.total_duty:financial.total_duty;
        const extra=isPart?part?.excess_weight:financial.excess_weight;
        rows.push({...base,...physical,
          totalDuty:duty===null||duty===undefined?'':String(duty),
          excessWeight:extra===null||extra===undefined?'':String(extra),
          ...(mergedRow?{excessWeight:merged.extra}:{}),
          legacyMasterDuty:isPart&&financial.total_duty!=null?String(financial.total_duty):'',
          emiratesConsolidated:Boolean(mergedRow),
          emiratesFinanceLocked:Boolean(mergedRow&&merged.locked),
          emiratesFinanceNote:mergedRow?merged.notes.join(' '):'',
          // One currently manifested physical part is not the full master.
          weight:isPart?physical.weight:totalWeight(data),
          bags:isPart?physical.bags:totalBags(data)
        });
      }
    }
    return Response.json({ok:true,rows,month,months:profitMonths()},{headers:{'Cache-Control':'no-store, private'}});
  }catch(error){
    return Response.json({ok:false,error:error?.message||'Import Profit Sheet unavailable.'},{status:503});
  }
}
export async function PATCH(request){
  const admin=adminOnly(request);
  if(!admin)return Response.json({ok:false,error:'Admin authorization required.'},{status:403});
  try{
    const body=await request.json();
    const awb=awbDigits(body?.mawb);
    const field=body?.field;
    if(!awb||!['totalDuty','excessWeight','rate','goodsCategory','goodsChargeOverride','driverExpense'].includes(field))
      return Response.json({ok:false,error:'Invalid profit-sheet update.'},{status:400});
    const value=field==='goodsCategory'?normalizeGoods(body?.value):numberField(body?.value);
    if(field==='goodsCategory'&&String(body?.value||'').trim()&&!value)
      return Response.json({ok:false,error:'Choose HH, Protein, Clothes, Battery, or Switch.'},{status:400});
    const sql=sqlClient();
    await ensureStore(sql);
    const [shipment]=await sql`SELECT awb,data FROM mayavi_shipments WHERE awb=${awb}
      AND COALESCE(data->>'shipmentType','IMPORT')='IMPORT' LIMIT 1`;
    if(!shipment)return Response.json({ok:false,error:'Import MAWB not found. Refresh the sheet.'},{status:404});
    if(field==='totalDuty'||field==='excessWeight'){
      const rowKey=String(body?.rowKey||'').trim();
      if(rowKey===awb&&awb.startsWith('176')){
        const [history]=await sql`SELECT count(*)::int AS n FROM mayavi_import_profit_part_duty WHERE awb=${awb}`;
        if(Number(history?.n)>0)return Response.json({ok:false,error:'Consolidated Emirates financials retain original part duty. Open Emirates source parts to edit.'},{status:409});
      }
      if(!rowKey||(!physicalImportProfitRows(shipment.data||{},awb).some(part=>part.rowKey===rowKey)&&!(rowKey===awb&&consolidatedEmiratesMovement(shipment.data||{},awb))))
        return Response.json({ok:false,error:'Shipment part changed or is not identified. Refresh the sheet and enter duty in the correct row.'},{status:409});
      if(field==='excessWeight'&&rowKey!==awb){
        await sql`INSERT INTO mayavi_import_profit_part_duty (awb,part_key,excess_weight,updated_by)
          VALUES (${awb},${rowKey},${value},${admin.username})
          ON CONFLICT (awb,part_key) DO UPDATE SET excess_weight=EXCLUDED.excess_weight,
          updated_by=EXCLUDED.updated_by,updated_at=now()`;
      }else if(field==='excessWeight'){
        await sql`INSERT INTO mayavi_import_profit (awb,excess_weight,updated_by)
          VALUES (${awb},${value},${admin.username})
          ON CONFLICT (awb) DO UPDATE SET excess_weight=EXCLUDED.excess_weight,
          updated_by=EXCLUDED.updated_by,updated_at=now()`;
      }else if(rowKey!==awb){
        await sql`INSERT INTO mayavi_import_profit_part_duty (awb,part_key,total_duty,updated_by)
          VALUES (${awb},${rowKey},${value},${admin.username})
          ON CONFLICT (awb,part_key) DO UPDATE SET total_duty=EXCLUDED.total_duty,
          updated_by=EXCLUDED.updated_by,updated_at=now()`;
      }else{
        await sql`INSERT INTO mayavi_import_profit (awb,total_duty,updated_by)
          VALUES (${awb},${value},${admin.username})
          ON CONFLICT (awb) DO UPDATE SET total_duty=EXCLUDED.total_duty,
          updated_by=EXCLUDED.updated_by,updated_at=now()`;
      }
    }else if(field==='rate'){
      await sql`INSERT INTO mayavi_import_profit (awb,rate,updated_by)
        VALUES (${awb},${value},${admin.username})
        ON CONFLICT (awb) DO UPDATE SET rate=EXCLUDED.rate,
        updated_by=EXCLUDED.updated_by,updated_at=now()`;
    }else if(field==='driverExpense'){
      await sql`INSERT INTO mayavi_import_profit (awb,driver_expense,updated_by)
        VALUES (${awb},${value},${admin.username})
        ON CONFLICT (awb) DO UPDATE SET driver_expense=EXCLUDED.driver_expense,
        updated_by=EXCLUDED.updated_by,updated_at=now()`;
    }else if(field==='goodsChargeOverride'){
      await sql`INSERT INTO mayavi_import_profit (awb,goods_charge_override,updated_by)
        VALUES (${awb},${value},${admin.username})
        ON CONFLICT (awb) DO UPDATE SET goods_charge_override=EXCLUDED.goods_charge_override,
        updated_by=EXCLUDED.updated_by,updated_at=now()`;
    }else{
      await sql`INSERT INTO mayavi_import_profit (awb,goods_category,updated_by)
        VALUES (${awb},${value},${admin.username})
        ON CONFLICT (awb) DO UPDATE SET goods_category=EXCLUDED.goods_category,
        updated_by=EXCLUDED.updated_by,updated_at=now()`;
    }
    return Response.json({ok:true,mawb:awb,field,value:value===null?(field==='driverExpense'?'2600':''):String(value)});
  }catch(error){
    return Response.json({ok:false,error:error?.message||'Could not save the amount.'},{status:400});
  }
}
