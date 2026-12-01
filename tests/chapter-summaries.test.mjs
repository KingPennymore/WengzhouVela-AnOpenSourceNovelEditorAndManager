import test from 'node:test';
import assert from 'node:assert/strict';
import {chapterSummaries,parseVela,setChapterSummary} from '../web/vela.mjs';

const novel='第一章 风起\n\n　　林舟来到港口。\n\n第二章 落雨\n\n　　旧友撑伞而来。';
const doc=(path,text)=>({id:path,name:path.split('/').at(-1),path,text,updatedAt:1});
const workspace=documents=>({documents,settings:{},treeRevision:0});
const work=(extra={})=>({version:3,kind:'workspace',id:'voyage',project:{name:'航程'},...extra});

test('chapter summaries create a work .vela that reads every file and keep the text intact', () => {
  const space=workspace([doc('散稿/正文.txt',novel)]),txt=space.documents[0];
  const result=setChapterSummary(space,txt,{key:'第一章 风起\u00000',title:'第一章 风起',summary:'林舟来到港口，遇到旧友。'});
  assert.equal(result.created,true);
  const created=space.documents.find(item=>item.path==='散稿/.vela'),config=JSON.parse(created.text);
  assert.equal(config.kind,'workspace');
  assert.equal(config.reading.items,undefined);
  assert.equal(config.editor,undefined);
  assert.deepEqual(config.chapters.templates,[]);
  assert.equal(config.chapters.summaries['正文.txt']['第一章 风起\u00000'].summary,'林舟来到港口，遇到旧友。');
  assert.equal(created.text.includes(novel),false);
  assert.equal(chapterSummaries(space,txt)['第一章 风起\u00000'].summary,'林舟来到港口，遇到旧友。');
});

test('chapter summaries use the covering .vela and preserve unrelated chapter settings', () => {
  const space=workspace([doc('航程/.vela',JSON.stringify(work({chapters:{templates:['第{序号}章 {标题}']},richText:{enabled:true}}))),doc('航程/卷一/正文.txt',novel)]),txt=space.documents[1];
  setChapterSummary(space,txt,{key:'第一章 风起\u00000',title:'第一章 风起',summary:'港口。'});
  const config=parseVela(space.documents[0].text);
  assert.deepEqual(config.chapters.templates,['第{序号}章 {标题}']);
  assert.equal(config.richText.enabled,true);
  assert.equal(config.chapters.summaries['卷一/正文.txt']['第一章 风起\u00000'].summary,'港口。');
  setChapterSummary(space,txt,{key:'第一章 风起\u00000',title:'第一章 风起',summary:''});
  const cleared=parseVela(space.documents[0].text);
  assert.deepEqual(cleared.chapters.templates,['第{序号}章 {标题}']);
  assert.equal(cleared.chapters.summaries,undefined);
});

test('invalid work configuration refuses the summary instead of creating a competing .vela', () => {
  const space=workspace([doc('散稿/.vela','{"version":3,"kind":"document"}'),doc('散稿/正文.txt',novel)]);
  assert.equal(setChapterSummary(space,space.documents[1],{key:'k',title:'t',summary:'s'}),null);
  assert.equal(space.documents.filter(item=>item.name==='.vela').length,1);
});
