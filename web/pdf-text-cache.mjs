// Both PDF search and source jumps need the same extracted items, but join them differently.
export function createPdfTextCache(maxUnits=2*1024*1024) {
  const byPdf=new WeakMap();
  return (pdf,number)=>{
    let cache=byPdf.get(pdf);
    if(!cache)byPdf.set(pdf,cache={pages:new Map(),units:0});
    const existing=cache.pages.get(number);
    if(existing){
      cache.pages.delete(number);
      cache.pages.set(number,existing);
      return existing.promise;
    }
    const entry={units:0,ready:false,promise:null};
    entry.promise=Promise.resolve().then(async()=>{
      const page=await pdf.getPage(number);
      const content=await page.getTextContent();
      const items=content.items.map(item=>item.str||'');
      const compact=items.join(''),search=items.join(' ').toLocaleLowerCase();
      entry.units=compact.length+search.length;
      entry.ready=true;
      cache.units+=entry.units;
      for(const [key,value] of cache.pages){
        if(cache.units<=maxUnits&&cache.pages.size<=192)break;
        if(value.ready){
          cache.pages.delete(key);
          cache.units-=value.units;
        }
      }
      return {compact,search};
    }).catch(error=>{cache.pages.delete(number);throw error;});
    cache.pages.set(number,entry);
    return entry.promise;
  };
}
