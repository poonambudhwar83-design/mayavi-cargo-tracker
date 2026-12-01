import {neon} from '@neondatabase/serverless';
import {createHash,createCipheriv,createDecipheriv,randomBytes,randomUUID} from 'node:crypto';
// Shared encrypted cache across serverless instances. Never log tokens or credentials.
let inFlight=null;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function cryptKey(secret,key){return createHash('sha256').update('mayavi-groww-token-v1\0'+secret+'\0'+key).digest();}
function seal(value,key){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);const body=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);return [iv,cipher.getAuthTag(),body].map(b=>b.toString('base64')).join('.');}
function open(value,key){const [iv,tag,body]=value.split('.').map(s=>Buffer.from(s,'base64'));const d=createDecipheriv('aes-256-gcm',key,iv);d.setAuthTag(tag);return Buffer.concat([d.update(body),d.final()]).toString('utf8');}
async function ctx(){
 const apiKey=process.env.GROWW_API_KEY,secret=process.env.GROWW_API_SECRET,url=process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED;
 if(!apiKey||!secret||!url)throw Error('Groww authentication configuration unavailable');
 const sql=neon(url),key=cryptKey(secret,apiKey),id=createHash('sha256').update(apiKey).digest('hex');
 await sql`CREATE TABLE IF NOT EXISTS mayavi_groww_auth_cache (id text PRIMARY KEY, ciphertext text, expires_at timestamptz, retry_at timestamptz, lease_until timestamptz, lease_id text)`;
 return {sql,key,id,apiKey,secret};
}
async function obtain(){
 const {sql,key,id,apiKey,secret}=await ctx(),lease=randomUUID();
 for(let attempt=0;attempt<6;attempt++){
 const rows=await sql`SELECT ciphertext,expires_at,retry_at,lease_until FROM mayavi_groww_auth_cache WHERE id=${id}`;
 const r=rows[0];if(r?.ciphertext&&Date.parse(r.expires_at)>Date.now()+30000){try{return open(r.ciphertext,key);}catch{}}
 if(r?.retry_at&&Date.parse(r.retry_at)>Date.now())throw Error('Groww authentication cooldown (rate limit); retry after '+new Date(r.retry_at).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata'}));
 const claimed=await sql`INSERT INTO mayavi_groww_auth_cache(id,lease_id,lease_until) VALUES(${id},${lease},now()+interval '25 seconds') ON CONFLICT(id) DO UPDATE SET lease_id=EXCLUDED.lease_id,lease_until=EXCLUDED.lease_until WHERE (mayavi_groww_auth_cache.lease_until IS NULL OR mayavi_groww_auth_cache.lease_until<now()) AND (mayavi_groww_auth_cache.retry_at IS NULL OR mayavi_groww_auth_cache.retry_at<=now()) AND (mayavi_groww_auth_cache.expires_at IS NULL OR mayavi_groww_auth_cache.expires_at<=now()+interval '30 seconds') RETURNING id`;
 if(!claimed.length){await sleep(700);continue;}
 try{
 const timestamp=String(Math.floor(Date.now()/1000)),checksum=createHash('sha256').update(secret+timestamp).digest('hex');
 const response=await fetch('https://api.groww.in/v1/token/api/access',{method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},body:JSON.stringify({key_type:'approval',checksum,timestamp}),cache:'no-store',signal:AbortSignal.timeout(10000)});
 if(!response.ok){const raw=response.headers.get('retry-after'),n=raw==null?NaN:Number(raw),seconds=Number.isFinite(n)?n:raw?Math.ceil((Date.parse(raw)-Date.now())/1000):NaN,delay=response.status===429?Math.max(900,Number.isFinite(seconds)?seconds:0):60;
 await sql`UPDATE mayavi_groww_auth_cache SET retry_at=now()+(${delay}::double precision*interval '1 second'),lease_until=NULL,lease_id=NULL WHERE id=${id} AND lease_id=${lease}`;
 throw Error('Groww authentication HTTP '+response.status+(response.status===429?' — rate limit; cooldown active':' — check daily approval'));}
 const b=await response.json();if(!b.token||b.isActive===false)throw Error('Groww approval pending');
 const raw=String(b.expiry||'').replace(' ','T'),expiry=Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(raw)?raw:raw+'+05:30'),until=Number.isFinite(expiry)&&expiry>Date.now()+60000?Math.min(expiry,Date.now()+21600000):Date.now()+300000;
 await sql`UPDATE mayavi_groww_auth_cache SET ciphertext=${seal(b.token,key)},expires_at=${new Date(until).toISOString()}::timestamptz,retry_at=NULL,lease_until=NULL,lease_id=NULL WHERE id=${id} AND lease_id=${lease}`;
 return b.token;
 }catch(e){await sql`UPDATE mayavi_groww_auth_cache SET retry_at=COALESCE(retry_at,now()+interval '60 seconds'),lease_until=NULL,lease_id=NULL WHERE id=${id} AND lease_id=${lease}`;throw e;}
 }
 throw Error('Groww authentication already in progress; retry later');
}
export async function accessToken(){if(!inFlight)inFlight=obtain().finally(()=>{inFlight=null;});return inFlight;}
export async function invalidateToken(value){const {sql,key,id}=await ctx();const r=(await sql`SELECT ciphertext FROM mayavi_groww_auth_cache WHERE id=${id}`)[0];if(!r?.ciphertext)return;try{if(open(r.ciphertext,key)!==value)return;}catch{return;}await sql`UPDATE mayavi_groww_auth_cache SET ciphertext=NULL,expires_at=NULL,retry_at=now()+interval '60 seconds' WHERE id=${id} AND ciphertext=${r.ciphertext}`;}
