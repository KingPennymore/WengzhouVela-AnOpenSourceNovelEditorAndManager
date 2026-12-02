// Highlighting for very long Markdown documents: parse only the slice around the viewport and map the token
// ranges back to absolute document positions. The parse runs in a Worker so the visible-slice pass cannot block
// typing; when Workers are unavailable the same slice is parsed on the main thread as a fallback.
import {Decoration, ViewPlugin} from '@codemirror/view';
import {markdownHighlightClass,markdownHighlightRanges} from './markdown-highlight-ranges.mjs';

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
const classesByIndex=new Map();
function decorations(ranges,length){
  return Decoration.set(ranges.filter(({from,to})=>from>=0&&to>from&&to<=length).flatMap(({from,to,styles})=>{
    const classes=[...new Set(styles.split(' ').map(index=>{
      if(!classesByIndex.has(index))classesByIndex.set(index,markdownHighlightClass(index));
      return classesByIndex.get(index);
    }))].filter(Boolean).join(' ');
    return classes?[Decoration.mark({class:classes}).range(from,to)]:[];
  }),true);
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
          this.decorations=decorations(Array.isArray(data.ranges)?data.ranges:[],this.view.state.doc.length);
          this.view.dispatch({});
        };
        this.worker.onerror=()=>{
          this.worker?.terminate();
          this.worker=null;
          if(!this.destroyed){this.build(this.view);this.view.dispatch({});}
        };
      }catch{
        this.worker=null;
      }
      this.build(view);
    }
    update(update){
      // Scrolling must repaint immediately; typing coalesces into one slice after the keys settle, so the
      // per-keystroke cost stays near zero while the colours catch up between bursts.
      if(update.docChanged){
        // Drop responses for the previous document immediately, before the debounce elapses.
        this.requestId++;
        this.decorations=this.decorations.map(update.changes);
        clearTimeout(this.timer);
        this.timer=setTimeout(()=>{
          this.timer=0;
          this.build(update.view);
          update.view.dispatch({});
        },60);
      }else if(update.viewportChanged){clearTimeout(this.timer);this.build(update.view);}
    }
    build(view){
      this.view=view;
      const id=++this.requestId;
      const parser=getParser();
      if(!parser){this.decorations=Decoration.set([]);return;}
      const slices=slicesFor(view);
      if(!slices.length){this.decorations=Decoration.set([]);return;}
      if(this.worker){
        try{this.worker.postMessage({id,slices});}
        catch{this.worker.terminate();this.worker=null;this.decorations=decorations(markdownHighlightRanges(parser,slices),view.state.doc.length);}
        return;
      }
      this.decorations=decorations(markdownHighlightRanges(parser,slices),view.state.doc.length);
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
