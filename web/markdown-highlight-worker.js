// Parses only the visible Markdown slices. Kept out of the page so a long document never blocks typing.
import {markdownLanguage} from '@codemirror/lang-markdown';
import {highlightTree} from '@lezer/highlight';
import {defaultHighlightStyle} from '@codemirror/language';

const parser=markdownLanguage.parser;

self.onmessage=({data})=>{
  const id=data?.id,ranges=[];
  if(Number.isSafeInteger(id)&&Array.isArray(data.slices)){
    for(const slice of data.slices){
      if(typeof slice?.text!=='string'||!Number.isSafeInteger(slice.start))continue;
      let tree;
      try{tree=parser.parse(slice.text);}catch{continue;}
      highlightTree(tree,defaultHighlightStyle,(from,to,classes)=>{
        const start=slice.start+from,end=slice.start+to;
        if(end<=slice.clipFrom||start>=slice.clipTo||end<=start)return;
        ranges.push({from:Math.max(start,slice.clipFrom),to:Math.min(end,slice.clipTo),class:classes});
      });
    }
  }
  ranges.sort((a,b)=>a.from-b.from||a.to-b.to);
  self.postMessage({id,ranges});
};
