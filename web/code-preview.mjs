import {highlightTree,classHighlighter} from '@lezer/highlight';
import {loadLanguage} from './languages.mjs';
import {createPreviewCache} from './preview-cache.mjs';
const aliases={javascript:'js',typescript:'ts',python:'py',bash:'sh',shell:'sh',latex:'tex',yml:'yaml',csharp:'cs',cpp:'cpp'};
const codeCache=createPreviewCache();
export async function highlightCode(element,text,name){
  if(text.length>200000)return;
  const support=await loadLanguage({name}),parser=support?.language?.parser||support?.parser;
  if(!element.isConnected||!parser)return;
  const tokens=codeCache(parser,text,source=>{
    const value=[];
    highlightTree(parser.parse(source),classHighlighter,(start,end,classes)=>value.push({start,end,classes}));
    return {value,units:value.length*20};
  });
  const fragment=element.ownerDocument.createDocumentFragment(),doc=element.ownerDocument;
  let from=0;
  for(const {start,end,classes} of tokens){
    if(start>from)fragment.append(doc.createTextNode(text.slice(from,start)));
    const span=doc.createElement('span');
    span.className=classes;
    span.textContent=text.slice(start,end);
    fragment.append(span);
    from=end;
  }
  if(from<text.length)fragment.append(doc.createTextNode(text.slice(from)));
  element.replaceChildren(fragment);
}
export function highlightMarkdown(root){return Promise.all([...root.querySelectorAll('pre>code')].map(code=>{const language=code.className.match(/language-([\w+-]+)/)?.[1];return language?highlightCode(code,code.textContent,'code.'+(aliases[language]||language)).catch(()=>{}):null;}));}
