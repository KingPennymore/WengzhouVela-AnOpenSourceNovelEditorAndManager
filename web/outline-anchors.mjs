import {outlineGroups} from './outline-collections.mjs';
import {parseOutline,outlineText} from './outline.mjs';

function entriesByPath(value){
  const paths=new Map();
  for(const {id:collection,value:group} of outlineGroups(value)){
    for(const [nodeId,node] of Object.entries(group.nodes)){
      for(const anchor of node.anchors||[]){
        const entries=paths.get(anchor.path)||[];
        entries.push({collection,nodeId,node,anchor});
        paths.set(anchor.path,entries);
      }
    }
  }
  return paths;
}

export class OutlineAnchors{
  constructor(workspace,remap,resolve){
    Object.assign(this,{workspace,remap,resolve});
    this.opened=new Map();
    this.dirty=new Set();
  }

  open(doc){
    let page=this.opened.get(doc.id);
    if(!page||page.text!==doc.text){
      page={text:doc.text,value:parseOutline(doc.text)};
      this.opened.set(doc.id,page);
    }
    return page.value;
  }

  accept(doc,text){
    const old=this.opened.get(doc.id);
    if(old?.pendingText!==undefined&&old.pendingText===text){
      // The internal update was already validated and only changed anchor offsets or flags.
      old.text=text;
      delete old.pendingText;
    }else{
      let kept;
      try{if(old&&outlineText(old.value)===text)kept=old.value;}catch{}
      // A direct outline edit can change paths, links and nodes even when it keeps the model instance.
      this.opened.set(doc.id,{text,value:kept||parseOutline(text)});
    }
    this.dirty.delete(doc.id);
  }

  entries(doc){
    if(!this.opened.size)return [];
    const path=doc.path||doc.name,result=[];
    const live=new Map(this.workspace().documents.map(source=>[source.id,source]));
    for(const [outlineId,stored] of this.opened){
      const source=live.get(outlineId);
      if(!source){this.opened.delete(outlineId);continue;}
      let page=stored;
      if(stored.text!==source.text){
        try{
          this.open(source);
          page=this.opened.get(outlineId);
        }catch{continue;}
      }
      page.paths??=entriesByPath(page.value);
      for(const {collection,nodeId,node,anchor} of page.paths.get(path)||[]){
        result.push({outlineId,collection,nodeId,title:node.title,anchor});
      }
    }
    return result;
  }

  changed(doc,changes,oldText,newText,entries=this.entries(doc)){
    for(const entry of entries){
      const next=this.remap([entry.anchor],changes,oldText,newText)[0];
      Object.assign(entry.anchor,next,{prefix:newText.slice(Math.max(0,next.offset-32),next.offset)});
      const page=this.opened.get(entry.outlineId);
      if(page)delete page.pendingText;
      this.dirty.add(entry.outlineId);
    }
  }

  locate(doc,anchor){
    const text=doc.text,quote=anchor.quote||'',context=anchor.prefix??anchor.context??'',hits=[];
    let from=0;
    while(quote&&hits.length<2){
      const at=text.indexOf(quote,from);
      if(at<0)break;
      if(!context||text.slice(Math.max(0,at-context.length),at)===context)hits.push(at);
      from=at+1;
    }
    const next=hits.length===1?this.resolve(text,{...anchor,offset:hits[0],context}):{...anchor,needsReview:true};
    Object.assign(anchor,next);
    if(!next.needsReview)delete anchor.invalid;
    this.mark(anchor);
    return next;
  }

  mark(anchor){
    for(const [id,page] of this.opened){
      const contains=outlineGroups(page.value).some(group=>Object.values(group.value.nodes).some(node=>node.anchors?.includes(anchor)));
      if(!contains)continue;
      // Explicit edits may change the reference path, unlike remapping from a text edit.
      delete page.paths;
      delete page.pendingText;
      this.dirty.add(id);
    }
  }

  text(doc){return outlineText(this.open(doc));}

  updates(){
    const result=[];
    if(!this.dirty.size)return result;
    const live=new Map(this.workspace().documents.map(doc=>[doc.id,doc]));
    for(const id of this.dirty){
      const page=this.opened.get(id),doc=live.get(id);
      if(page&&doc&&page.text===doc.text){
        const text=page.pendingText=outlineText(page.value);
        result.push({doc,text});
      }
    }
    return result;
  }
}
