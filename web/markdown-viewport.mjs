// Highlighting for very long Markdown documents: parse only the slice around the viewport and map the token
// ranges back to absolute document positions. The parse runs in a Worker so the visible-slice pass cannot block
// typing; when Workers are unavailable the same slice is parsed on the main thread as a fallback.
import {Decoration, ViewPlugin} from '@codemirror/view';
import {highlightTree} from '@lezer/highlight';
import {defaultHighlightStyle} from '@codemirror/language';

// Enough context for headings, lists and fenced blocks that begin just outside the screen, without reading the file.
const CONTEXT = 3000;
const WORKER = './markdown-highlight-worker.js';
const USE_WORKER = !globalThis.__VELA_NO_MARKDOWN_WORKER;

function slicesFor(view){
  const {state}=view,slices=[];
  for(const {from,to} of view.visibleRanges){
    if(to<=from)continue;
    // Prefer whole lines for block syntax, but never let a single enormous line drag the slice past the budget.
    const rawStart=Math.max(0,from-CONTEXT),rawEnd=Math.min(state.doc.length,to+CONTEXT);
    const lineStart=state.doc.lineAt(rawStart).from,lineEnd=state.doc.lineAt(rawEnd).to;
    const start=rawStart-lineStart<=1000?lineStart:rawStart;
    const end=lineEnd-rawEnd<=1000?lineEnd:rawEnd;
    if(end<=start)continue;
    slices.push({start,text:state.sliceDoc(start,end),clipFrom:from,clipTo:to});
  }
  return slices;
}
function decorations(ranges){
  return Decoration.set(ranges.map(({from,to,class:classes})=>Decoration.mark({class:classes}).range(from,to)),true);
}
function fallbackParse(parser,slices){
  const ranges=[];
  for(const slice of slices){
    let tree;
    try{tree=parser.parse(slice.text);}catch{continue;}
    highlightTree(tree,defaultHighlightStyle,(from,to,classes)=>{
      const start=slice.start+from,end=slice.start+to;
      if(end<=slice.clipFrom||start>=slice.clipTo||end<=start)return;
      ranges.push({from:Math.max(start,slice.clipFrom),to:Math.min(end,slice.clipTo),class:classes});
    });
  }
  ranges.sort((a,b)=>a.from-b.from||a.to-b.to);
  return decorations(ranges);
}

export function viewportMarkdown(getParser){
  return ViewPlugin.fromClass(class {
    constructor(view){
      this.view=view;
      this.decorations=Decoration.set([]);
      this.timer=0;
      this.requestId=0;
      this.destroyed=false;
      this.worker=null;
      if(USE_WORKER)try{
        this.worker=new Worker(WORKER);
        this.worker.onmessage=({data})=>{
          if(this.destroyed||!data||data.id!==this.requestId)return;
          this.decorations=decorations(Array.isArray(data.ranges)?data.ranges:[]);
          this.view?.dispatch({});
        };
        this.worker.onerror=()=>{
          this.worker?.terminate();
          this.worker=null;
          if(!this.destroyed)this.build(this.view);
        };
      }catch{
        this.worker=null;
      }
      this.build(view);
    }
    update(update){
      // Scrolling must repaint immediately; typing coalesces into one slice after the keys settle, so the
      // per-keystroke cost stays near zero while the colours catch up between bursts.
      if(update.viewportChanged){clearTimeout(this.timer);this.build(update.view);}
      else if(update.docChanged){
        clearTimeout(this.timer);
        this.timer=setTimeout(()=>{
          this.timer=0;
          this.build(update.view);
          update.view.requestMeasure();
        },60);
      }
    }
    build(view){
      this.view=view;
      const parser=getParser();
      if(!parser){this.decorations=Decoration.set([]);return;}
      const slices=slicesFor(view);
      if(!slices.length){this.decorations=Decoration.set([]);return;}
      if(this.worker){
        this.requestId++;
        try{this.worker.postMessage({id:this.requestId,slices});}
        catch{this.worker=null;this.decorations=fallbackParse(parser,slices);}
        return;
      }
      this.decorations=fallbackParse(parser,slices);
    }
    destroy(){
      this.destroyed=true;
      clearTimeout(this.timer);
      this.worker?.terminate();
      this.worker=null;
      this.view=null;
    }
  },{decorations:value=>value.decorations});
}
