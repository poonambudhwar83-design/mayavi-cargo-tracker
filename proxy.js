import { NextResponse } from 'next/server';
import { readSession } from './lib/mayaviAuth.js';

export function proxy(request) {
  // Check the signed identity before applying the requested path's API policy.
  const session = readSession({headers:request.headers,url:new URL('/api/auth',request.url).href});
  if(session?.branchScope==='STOCKS'){
    const path=request.nextUrl.pathname;
    if(path!=='/' && path!=='/api/auth' && !(path==='/api/stocks' && request.method==='GET')){
      return NextResponse.json({error:'Stocks access only.'},{status:403});
    }
  }
  return NextResponse.next();
}

export const config={matcher:'/((?!_next/static/|_next/image|favicon.ico).*)'};
