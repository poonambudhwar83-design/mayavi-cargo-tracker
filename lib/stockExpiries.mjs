// Use the provider's exchange calendar, including holiday-adjusted expiries.
export async function upcomingExpiries(provider,exchange,symbol,today,wanted=''){
  const year=Number(today.slice(0,4));
  const load=async y=>{
    const result=await provider('/v1/historical/expiries',{exchange,underlying_symbol:symbol,year:y});
    return (result?.expiries||[]).filter(d=>validDate(d)&&d>=today);
  };
  const dates=await load(year);
  // Include January in the December selector even when December contracts remain.
  if(today.slice(5,7)==='12'||!dates.some(d=>d>today)||wanted?.startsWith(String(year+1)+'-')){
    try{dates.push(...await load(year+1));}
    catch(error){
      // A failed optional request must not hide a usable current-year contract.
      if(!dates.length||wanted?.startsWith(String(year+1)+'-')||/429/.test(error.message))throw error;
    }
  }
  return [...new Set(dates)].sort();
}

function validDate(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const stamp=Date.parse(value);
  return Number.isFinite(stamp)&&new Date(stamp).toISOString().slice(0,10)===value;
}

export function expiryLabel(value){
  return validDate(value)?new Date(value).toLocaleDateString('en-GB',{
    day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'
  }):'Awaiting Groww data';
}
