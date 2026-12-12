// Cache immutable preview data. Keep large inputs usable without retaining them across views.
export function createPreviewCache(maxUnits=2*1024*1024) {
  const records=new Map();
  let units=0;
  return (key,source,render)=>{
    const previous=records.get(key);
    if(previous?.source===source){
      records.delete(key);
      records.set(key,previous);
      return previous.value;
    }
    if(previous){units-=previous.units;records.delete(key);}
    const result=render(source);
    const cost=source.length+result.units;
    if(cost<=maxUnits){
      records.set(key,{source,value:result.value,units:cost});
      units+=cost;
      while(units>maxUnits||records.size>32){
        const oldest=records.keys().next().value;
        units-=records.get(oldest).units;
        records.delete(oldest);
      }
    }
    return result.value;
  };
}
