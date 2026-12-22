import crypto from 'node:crypto';

export const SESSION_COOKIE='mayavi_session';
export const SESSION_MAX_AGE=12*60*60;

function secret(){
  const explicit=process.env.MAYAVI_SESSION_SECRET||process.env.MAYAVI_ADMIN_KEY||'';
  if(explicit)return explicit;
  const databaseSecret=process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED||'';
  if(!databaseSecret)return'';
  return crypto.createHash('sha256').update(`mayavi-session:${databaseSecret}`).digest('hex');
}
function encode(value){return Buffer.from(value).toString('base64url')}
function decode(value){return Buffer.from(value,'base64url').toString('utf8')}
function secureEqual(a='',b=''){
  const aa=Buffer.from(String(a)),bb=Buffer.from(String(b));
  return aa.length===bb.length&&crypto.timingSafeEqual(aa,bb);
}
function sign(body){
  const key=secret();
  if(!key)throw new Error('Mayavi secure session is not configured.');
  return crypto.createHmac('sha256',key).update(body).digest('base64url');
}

export function normalizeUsername(value=''){
  return String(value||'').trim().toLowerCase().replace(/\s+/g,'');
}
export function hashPassword(password,salt=crypto.randomBytes(16).toString('hex')){
  const hash=crypto.scryptSync(String(password),salt,64).toString('hex');
  return {salt,hash};
}
export function verifyPassword(password,salt,expectedHash){
  if(!salt||!expectedHash)return false;
  const actual=crypto.scryptSync(String(password),String(salt),64).toString('hex');
  return secureEqual(actual,expectedHash);
}
export function verifyAdminPassword(password=''){
  const configured=process.env.MAYAVI_ADMIN_KEY||'';
  return Boolean(configured&&secureEqual(password,configured));
}
export function createSessionToken(user={}){
  const payload={
    username:normalizeUsername(user.username),
    displayName:String(user.displayName||user.username||'').trim(),
    role:String(user.branchScope||'').toUpperCase()==='HARYANA'?'haryana_admin':user.role==='admin'?'admin':'employee',
    branchScope:String(user.branchScope||'').toUpperCase(),
    sessionVersion:Number(user.sessionVersion||0),
    exp:Math.floor(Date.now()/1000)+SESSION_MAX_AGE
  };
  const body=encode(JSON.stringify(payload));
  return `${body}.${sign(body)}`;
}
export function readSession(request){
  try{
    const cookie=request?.headers?.get('cookie')||'';
    const token=cookie.split(';').map(x=>x.trim()).find(x=>x.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length+1)||'';
    const [body,sig]=token.split('.');
    if(!body||!sig||!secureEqual(sign(body),sig))return null;
    const payload=JSON.parse(decode(body));
    if(!payload?.username||!payload?.displayName||!payload?.exp||payload.exp<Math.floor(Date.now()/1000))return null;
    const branchScope=String(payload.branchScope||'').toUpperCase();
    const role=payload.role==='haryana_admin'?'haryana_admin':payload.role==='admin'?'admin':'employee';
    const username=normalizeUsername(payload.username);
    if(username==='naman')return null;
    if(branchScope==='STOCKS'||username==='ashok'){
      if(username!=='ashok'||role!=='employee'||branchScope!=='STOCKS')return null;
      const path=new URL(request.url).pathname;
      if(path!=='/api/auth' && !(path==='/api/stocks' && request.method==='GET'))return null;
    }
    if(branchScope==='HARYANA'||role==='haryana_admin'){
      if(branchScope!=='HARYANA'||role!=='haryana_admin'||normalizeUsername(payload.username)!=='haryanaadmin')return null;
      // This account can use ONLY its authenticated read-only feed and session endpoint.
      // All other existing Mayavi APIs receive no session, including shipment writes.
      const path=new URL(request.url).pathname;
      if(!['/api/auth','/api/haryana-admin','/api/branch-loads','/api/shipments','/api/track','/api/turkish-screenshot','/api/jepo-tracking'].includes(path))return null;
    }
    if(branchScope==='STUDY_NOTES'){
      // Joya's account is strictly read-only. Only the Notes GET APIs and
      // login/session management may see her session. POST/PATCH/DELETE are
      // separately forbidden by both Notes API route handlers.
      if(role!=='employee'||normalizeUsername(payload.username)!=='joya')return null;
      const path=new URL(request.url).pathname;
      if(!['/api/auth','/api/study-notes','/api/study-chapters'].includes(path))return null;
    }
    if(branchScope==='LIBRARY'){
      // Haryana Library is an editable library-only account. It may never
      // access cargo, payroll, accounts, branches or other Mayavi APIs.
      if(role!=='employee'||normalizeUsername(payload.username)!=='haryana')return null;
      const path=new URL(request.url).pathname;
      if(!['/api/auth','/api/library-management','/api/library-expenses'].includes(path))return null;
    }
    if(branchScope==='ACCOUNTS'){
      // The finance-only employee may access ONLY authentication and the two
      // Accounts APIs. All shipment, salary, profit and other APIs are denied.
      if(role!=='employee'||normalizeUsername(payload.username)!=='accounts')return null;
      const path=new URL(request.url).pathname;
      if(!['/api/auth','/api/accounts','/api/accounts/summary'].includes(path))return null;
    }
    return {username:normalizeUsername(payload.username),displayName:String(payload.displayName),role,branchScope,sessionVersion:Number(payload.sessionVersion||0),exp:payload.exp};
  }catch{return null}
}
// Shared authorization for the main Admin and the tightly scoped Library user.
export function libraryAccessSession(request){
  const session=readSession(request);
  return session&&(session.role==='admin'||(
    session.role==='employee'&&session.branchScope==='LIBRARY'&&session.username==='haryana'
  ))?session:null;
}
export function sessionCookie(token,maxAge=SESSION_MAX_AGE){
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
export function clearSessionCookie(){
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}
