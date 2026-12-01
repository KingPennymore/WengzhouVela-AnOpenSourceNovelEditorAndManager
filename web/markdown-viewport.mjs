// Highlighting for very long Markdown documents: parse only the slice around the viewport and map the token
// ranges back to absolute document positions. The full-document language extension stays off in this mode, so a
// keystroke never re-parses the whole file; colours still follow the same default highlight style as normal files.
import {Decoration, ViewPlugin} from '@codemirror/view';
import {highlightTree} from '@lezer/highlight';
import {defaultHighlightStyle} from '@codemirror/language';

// Enough context for headings, lists and fenced blocks that begin just outside the screen, without reading the file.
const CONTEXT = 3000;

export function viewportMarkdown(getParser){
  return ViewPlugin.fromClass(class {
    constructor(view){this.decorations=this.build(view);this.timer=0;}
    update(update){
      // Scrolling must repaint immediately; typing coalesces into one slice after the keys settle, so the
      // per-keystroke cost stays near zero while the colours catch up between bursts.
      if(update.viewportChanged){clearTimeout(this.timer);this.decorations=this.build(update.view);}
      else if(update.docChanged){
        clearTimeout(this.timer);
        this.timer=setTimeout(()=>{this.decorations=this.build(update.view);update.view.requestMeasure();},60);
      }
    }
    destroy(){clearTimeout(this.timer);}
    build(view){
      const parser=getParser();
      if(!parser)return Decoration.set([]);
      const {state}=view,ranges=[];
      for(const {from,to} of view.visibleRanges){
        if(to<=from)continue;
        // Prefer whole lines for block syntax, but never let a single enormous line drag the slice past the budget.
        const rawStart=Math.max(0,from-CONTEXT),rawEnd=Math.min(state.doc.length,to+CONTEXT);
        const lineStart=state.doc.lineAt(rawStart).from,lineEnd=state.doc.lineAt(rawEnd).to;
        const start=rawStart-lineStart<=1000?lineStart:rawStart;
        const end=lineEnd-rawEnd<=1000?lineEnd:rawEnd;
        if(end<=start)continue;
        let tree;
        try{tree=parser.parse(state.sliceDoc(start,end));}catch{continue;}
        highlightTree(tree,defaultHighlightStyle,(_a,_b,classes)=>{
          const a=start+_a,b=start+_b;
          if(b<=from||a>=to)return;
          ranges.push(Decoration.mark({class:classes}).range(Math.max(a,from),Math.min(b,to)));
        });
      }
      ranges.sort((a,b)=>a.from-b.from||a.to-b.to);
      return Decoration.set(ranges,true);
    }
  },{decorations:value=>value.decorations});
}
