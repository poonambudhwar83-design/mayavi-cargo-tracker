// Keep verified contract sizes for the register after the instrument master
// drops expired contracts. Never write assumptions or edit original trades.
export async function resolveUnits(sql,user,rows,lookup){
  if(!rows.length)return;
  const unique=new Map(rows.filter(r=>r.key).map(r=>[r.key,r]));
  const sizes=new Map();
  let writable=false;
  try{
    await sql`CREATE TABLE IF NOT EXISTS mayavi_admin_paper_units (
      username text NOT NULL, contract text NOT NULL, expiry date NOT NULL,
      units integer NOT NULL CHECK(units>0), PRIMARY KEY(username,contract,expiry))`;
    const saved=await sql`SELECT contract,expiry::text AS expiry,units FROM mayavi_admin_paper_units
      WHERE username=${user} AND contract=ANY(${[...unique.keys()]}::text[])`;
    for(const r of saved)if(unique.get(r.contract)?.expiry===r.expiry)sizes.set(r.contract,r.units);
    writable=true;
  }catch{ /* Read-only databases can still use the live instrument master. */ }
  const verified=[];
  await Promise.all([...unique.values()].map(async r=>{
    if(sizes.has(r.key))return;
    const n=await lookup(r.symbol,r.expiry,r.key,r.side,r.strike).catch(()=>null);
    if(!Number.isSafeInteger(n)||n<=0)return;
    sizes.set(r.key,n);
    verified.push({contract:r.key,expiry:r.expiry,units:n});
  }));
  if(writable&&verified.length){
    try{
      await sql`INSERT INTO mayavi_admin_paper_units(username,contract,expiry,units)
        SELECT ${user},contract,expiry,units FROM jsonb_to_recordset(${JSON.stringify(verified)}::jsonb)
        AS v(contract text,expiry date,units integer) ON CONFLICT DO NOTHING`;
    }catch{ /* A cache failure must not block today's report. */ }
  }
  for(const r of rows)if(!r.lot&&unique.get(r.key)?.expiry===r.expiry)r.lot=sizes.get(r.key)||null;
}
