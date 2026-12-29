import ExcelJS from 'exceljs';

// SpreadsheetML permits omitted row and cell references. ExcelJS 4.4 parses
// an omitted row number as NaN. Repair only the in-memory worksheet XML.
function explicitRows(xml){
  let previous=0;
  return xml.replace(/<row(?=[\s/>])([^>]*?)(\/>|>[\s\S]*?<\/row\s*>)/g,(full,attrs,body)=>{
    const declared=attrs.match(/\sr\s*=\s*["'](\d+)["']/);
    const rows=new Set();
    for(const ref of body.matchAll(/<c(?=[\s/>])[^>]*?\sr\s*=\s*["'][A-Z]+(\d+)["']/g))
      rows.add(Number(ref[1]));
    const number=declared?Number(declared[1]):(rows.values().next().value??previous+1);
    if(rows.size>1||(rows.size&&!rows.has(number))||number<=previous||number>1048576)
      throw Error('Conflicting Excel row references. Save a fresh .xlsx copy and retry.');
    previous=number;
    let col=0;
    const cells=body.replace(/<c(?=[\s/>])[^>]*>/g,tag=>{
      const address=tag.match(/\sr\s*=\s*["']([A-Z]+)\d+["']/);
      if(address){
        col=[...address[1]].reduce((n,ch)=>26*n+ch.charCodeAt(0)-64,0);
        return tag;
      }
      let name='';
      for(let n=++col;n>0;n=Math.floor((n-1)/26))name=String.fromCharCode(65+(n-1)%26)+name;
      return tag.replace('<c','<c r="'+name+number+'"');
    });
    return '<row'+(declared?'':' r="'+number+'"')+attrs+cells;
  });
}

export async function loadExpenseWorkbook(bytes,zip){
  try{
    return await new ExcelJS.Workbook().xlsx.load(bytes);
  }catch(error){
    if(error.message!=='Invalid row number in model')throw error;
    for(const file of zip.file(/^xl\/worksheets\/[^/]+\.xml$/i)){
      const xml=await file.async('string');
      const repaired=explicitRows(xml);
      if(repaired!==xml)zip.file(file.name,repaired);
    }
    const fixed=await zip.generateAsync({type:'nodebuffer'});
    return new ExcelJS.Workbook().xlsx.load(fixed);
  }
}
