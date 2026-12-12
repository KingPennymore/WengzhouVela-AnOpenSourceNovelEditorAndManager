import assert from 'node:assert/strict';
import test from 'node:test';
import {createPreviewCache} from '../web/preview-cache.mjs';
import {createPdfTextCache} from '../web/pdf-text-cache.mjs';
import {indexInlineSegments,inlineSegments} from '../web/rich-text.mjs';

test('preview cache reuses exact content and type but does not retain oversized sources',()=>{
  const cached=createPreviewCache(12);
  let renders=0;
  const render=text=>({value:++renders,units:text.length});
  assert.equal(cached('document','abcd',render),1);
  assert.equal(cached('document','abcd',render),1);
  assert.equal(cached('document','abce',render),2);
  assert.equal(cached('document','oversized',render),3);
  assert.equal(cached('document','oversized',render),4);
});

test('PDF search and source jumps share one in-flight extraction per page',async()=>{
  const cached=createPdfTextCache(100);
  let loaded=0;
  const pdf={getPage:async()=>({getTextContent:async()=>{loaded++;return {items:[{str:'Text'},{str:'Line'}]};}})};
  assert.deepEqual(await Promise.all([cached(pdf,1),cached(pdf,1)]),[
    {compact:'TextLine',search:'text line'},{compact:'TextLine',search:'text line'},
  ]);
  assert.equal(loaded,1);
  await cached(pdf,2);
  assert.equal(loaded,2);
});

test('indexed inline rendering preserves overlapping marks, ruby and clipped ranges',()=>{
  const text='abcdefghijklmnopqrstuvwxyz';
  const marks=[
    {group:'marks',type:'ruby',from:4,to:7,value:'annotation'},
    {group:'marks',type:'strong',from:2,to:15},
    {group:'marks',type:'emphasis',from:5,to:11},
    {group:'marks',type:'ruby',from:5,to:9,value:'overlap'},
    {group:'marks',type:'style',value:'named',from:0,to:25},
    {group:'blocks',type:'align',from:0,to:23,value:'center'},
  ];
  const indexed=indexInlineSegments(marks);
  for(let from=0;from<text.length;from++){
    for(let to=from;to<=text.length;to++)assert.deepEqual(indexed(text,from,to),inlineSegments(text,from,to,marks));
  }
});
