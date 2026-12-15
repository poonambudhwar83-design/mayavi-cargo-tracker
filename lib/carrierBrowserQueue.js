// A warm Vercel worker shares Chromium's extraction directory. Serialize
// these adapters, coalesce concurrent requests and bound queueing latency.
export function carrierBrowserQueue(maxWait=35000){
  let tail=Promise.resolve();
  const pending=new Map();
  return async function lookup(mawb,run){
    if(pending.has(mawb))return structuredClone(await pending.get(mawb));
    if(pending.size>=3)return {ok:false,reason:'Carrier browser queue full, retry later'};
    const previous=tail;
    const expires=Date.now()+maxWait;
    const task=previous.then(()=>Date.now()>expires?
      {ok:false,reason:'Carrier browser wait expired, retry later'}:run());
    tail=task.catch(()=>{});
    pending.set(mawb,task);
    try{return structuredClone(await task)}
    finally{pending.delete(mawb)}
  };
}
