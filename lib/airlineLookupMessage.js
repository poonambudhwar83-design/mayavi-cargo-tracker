export function airlineLookupMessage(row){
  const prefix=String(row.mawb||'').slice(0,3);
  if(!['125','176'].includes(prefix))return '';
  const name=prefix==='125'?'IAG Cargo':'Emirates SkyCargo';
  const error=String(row.trackingError||'');
  if(!error)return '';
  if(/CHECK DIGIT MISMATCH/i.test(error))return name+' • Check the MAWB number against the original waybill.';
  if(/SHIPMENT NOT FOUND|NO MATCHING RECORD/i.test(error))
    return name+' returned no match. Check the MAWB. Saved details retained.';
  if(/timeout|timed out/i.test(error))return name+' timed out. Saved details retained.';
  return name+' live check failed. Saved details retained.';
}
