// Use semantic style indexes on the wire: StyleModule generates CSS class names
// independently in the main and Worker bundles.
import {defaultHighlightStyle} from '@codemirror/language';
import {highlightTree,tagHighlighter} from '@lezer/highlight';

const specs=defaultHighlightStyle.specs;
const wireStyle=tagHighlighter(specs.map(({tag},index)=>({tag,class:String(index)})));
export const markdownHighlightClass=index=>defaultHighlightStyle.style([].concat(specs[index].tag));
export function markdownHighlightRanges(parser,slices){
  const ranges=[];
  for(const slice of slices){
    if(typeof slice?.text!=='string'||!Number.isSafeInteger(slice.start))continue;
    let tree;
    try{tree=parser.parse(slice.text);}catch{continue;}
    highlightTree(tree,wireStyle,(from,to,styles)=>{
      const start=slice.start+from,end=slice.start+to;
      if(end<=slice.clipFrom||start>=slice.clipTo||end<=start)return;
      ranges.push({from:Math.max(start,slice.clipFrom),to:Math.min(end,slice.clipTo),styles});
    });
  }
  return ranges.sort((a,b)=>a.from-b.from||a.to-b.to);
}
