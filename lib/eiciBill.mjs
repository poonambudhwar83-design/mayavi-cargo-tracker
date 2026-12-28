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
// The EICI export invoice lists the rates once and the billed weights in its annexure.
function pageText(items){
  const lines=[];
  for(const t of items.filter(t=>t.str?.trim()&&t.transform).sort((a,b)=>b.transform[5]-a.transform[5])){
    if(!lines.length||lines.at(-1)[0].transform[5]-t.transform[5]>4)lines.push([]);
    lines.at(-1).push(t);
  }
  return lines.flatMap(line=>line.sort((a,b)=>a.transform[4]-b.transform[4]))
    .map(t=>t.str.trim()).join(' ').replace(/\s+/g,' ');
}
const cents=s=>Math.round(Number(s.replaceAll(',',''))*100);
export function exportBill(pages){
  const cover=pages[0]||'';
  if(!/EXPRESS INDUSTRY COUNCIL OF INDIA/i.test(cover)||!/EXPORT\s*-\s*BILL/i.test(cover))return null;
  const invoice=cover.match(/Invoice\s*:\s*(\d+)/i)?.[1];
  const detail=pages.slice(1).join(' ');
  const rates=[...cover.matchAll(/@\s*Rs\.?\s*([\d,.]+)\s+Per Kg for\s+([\d,.]+)\s+(?:Kgs\s+)?([\d,.]+)/gi)];
  const gross=detail.match(/Gross Total\s+([\d,.]+)/i)?.[1];
  const fail=()=>{throw Error('EICI invoice or weight mismatch')};
  if(!invoice||detail.match(/Invoice No\.\s*(\d+)/i)?.[1]!==invoice||!gross||
    !/Facilitation Fees/i.test(cover)||!/X-Ray Charges/i.test(cover)||rates.length!==2||
    !/9\.00%\s*Add\s*:\s*SGST|9\.00%\s*SGST/i.test(cover)||!/9\.00%\s*CGST/i.test(cover))fail();
  const weight=cents(gross);
  const fees=rates.map(([,price,kg,charge])=>{
    const rate=cents(price);
    if(!weight||!rate||!Number.isSafeInteger(rate*weight)||cents(kg)!==weight||Math.round(rate*weight/100)!==cents(charge))fail();
    return rate;
  });
  const rate=fees[0]+fees[1],grouped=new Map();
  let total=0,count=0;
  for(let i=1;i<pages.length;i++){
    const re=/\b(\d{2}-[A-Z]{3}-\d{4})\s+[\d,]+\.\d{2}\s+(\d{11})(KRI|KCC?)?\s+(\d+)\s+([\d,]+\.\d{2})\b/gi;
    for(const [,date,awb,suffix,bags,kg] of pages[i].matchAll(re)){
      const row=grouped.get(awb)||{awb,parts:[],units:0};
      const tag=suffix||'';
      if(row.parts.some(p=>p.tag===tag)||!cents(kg))fail();
      row.units+=cents(kg);total+=cents(kg);count++;
      row.parts.push({page:i+1,date,tag,kg,bags});
      grouped.set(awb,row);
    }
  }
  if(total!==weight||count>2000)fail();
  const rows=[...grouped.values()].map(({awb,parts,units})=>({
    awb,page:[...new Set(parts.map(p=>p.page))].join(', '),
    source:parts.map(p=>p.date+' '+awb+p.tag+' · '+p.kg+' kg').join(' + '),
    kg:units/100,amount:(Math.round(units*rate/100)/100).toFixed(2)
  }));
  const invoiceTotal=cover.match(/Grand Total\s*:\s*([\d,.]+)/i)?.[1];
  const rounded=rows.reduce((sum,r)=>sum+cents(r.amount)+Math.round(cents(r.amount)*18/100),0);
  const difference=invoiceTotal?' Total before invoice adjustments ₹'+(rounded/100).toFixed(2)+' · invoice ₹'+invoiceTotal+' · difference ₹'+((rounded-cents(invoiceTotal))/100).toFixed(2)+'.':'';
  const summary='Invoice '+invoice+' · '+count+' lines · '+weight/100+' kg · ₹'+fees[0]/100+' facilitation + ₹'+fees[1]/100+' X-ray per kg. Combined split weights by MAWB. GST rounded per MAWB.'+difference;
  return {rows,reviewPages:[],summary};
}
export async function readBill(bytes){
  const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task=getDocument({data:new Uint8Array(bytes),isEvalSupported:false,useSystemFonts:true});
  try{
    const pdf=await task.promise,rows=[],reviewPages=[],pages=[];
    if(pdf.numPages>60)throw Error('Split the PDF into files of up to 60 pages.');
    for(let i=1;i<=pdf.numPages;i++){
      const page=await pdf.getPage(i);
      const {items}=await page.getTextContent();
      pages.push(pageText(items));
      const found=billLines(items,i);
      if(!found.length)reviewPages.push(i);
      rows.push(...found);page.cleanup();
      if(rows.length>2000)throw Error('Split the bill into smaller files.');
    }
    return exportBill(pages)??{rows,reviewPages};
  }finally{await task.destroy();}
}
