// Extract only explicit pre-tax labels or aligned columns. Never guess from the last number.
const label=/^(?:taxable (?:amount|value)|eici(?: amount| charges?)?|base amount|amount before (?:tax|gst))$/i;
const money=s=>/^(?:₹|INR|Rs\.?)?\s*(?:\d{1,10}|\d{1,3}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/i.test(s.trim())
  ?s.replace(/[^\d.]/g,''):'';
export function billLines(items,page){
  const lines=new Map(),rows=[];
  for(const item of items){
    if(!item.str?.trim()||!item.transform)continue;
    const [x,y]=item.transform.slice(4);
    const k=Math.round(y);
    const row=lines.get(k)||lines.get(k-1)||lines.get(k+1)||[];
    if(!row.length)lines.set(k,row);
    row.push({x,text:item.str.trim(),right:x+item.width});
  }
  let column=null;
  for(const [,cells] of [...lines].sort(([a],[b])=>b-a)){
    cells.sort((a,b)=>a.x-b.x);
    const source=cells.map(c=>c.text).join(' ');
    const ids=[...source.matchAll(/\b(\d{3})\s*[-–‑]?\s*(\d{4})\s*(\d{4})\b/g)];
    if(!ids.length){
      const headings=cells.filter(c=>label.test(c.text));
      if(headings.length)column=headings.length===1?headings[0]:null;
      continue;
    }
    const explicit=source.match(/\b(?:EICI(?: amount| charges?)?|taxable (?:amount|value)|base amount)\s*[:=]\s*((?:₹|INR|Rs\.?)?\s*[\d,.]+)/i);
    const aligned=column?cells.filter(c=>money(c.text)&&Math.max(c.x,column.x)<Math.min(c.right,column.right)):[];
    const amount=ids.length!==1||/incl(?:usive)?\.?\s*(?:of\s*)?(gst|tax)|credit note/i.test(source)?'':
      explicit?money(explicit[1]):aligned.length===1?money(aligned[0].text):'';
    for(const m of ids)rows.push({awb:m[1]+m[2]+m[3],source:source.slice(0,500),page,amount});
  }
  return rows;
}
export async function readBill(bytes){
  const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task=getDocument({data:new Uint8Array(bytes),isEvalSupported:false,useSystemFonts:true});
  try{
    const pdf=await task.promise,rows=[],reviewPages=[];
    if(pdf.numPages>60)throw Error('Split the PDF into files of up to 60 pages.');
    for(let i=1;i<=pdf.numPages;i++){
      const page=await pdf.getPage(i);
      const found=billLines((await page.getTextContent()).items,i);
      if(!found.length)reviewPages.push(i);
      rows.push(...found);page.cleanup();
      if(rows.length>2000)throw Error('Split the bill into smaller files.');
    }
    return {rows,reviewPages};
  }finally{await task.destroy();}
}
