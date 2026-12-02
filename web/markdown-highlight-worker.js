// Parse visible Markdown slices off the editor's main thread.
import {markdownLanguage} from '@codemirror/lang-markdown';
import {markdownHighlightRanges} from './markdown-highlight-ranges.mjs';

self.onmessage=({data})=>{
  const {id,slices}=data||{};
  if(Number.isSafeInteger(id)&&Array.isArray(slices)){
    self.postMessage({id,ranges:markdownHighlightRanges(markdownLanguage.parser,slices)});
  }
};
