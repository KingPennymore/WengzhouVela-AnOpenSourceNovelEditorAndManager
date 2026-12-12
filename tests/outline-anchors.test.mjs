import {outlineFixture} from './planning-fixtures.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DocumentService} from '../web/document-service.mjs';
import {createOutline,outlineText,parseOutline} from '../web/outline.mjs';
test('outline anchors write back on inserts and deletions and save with the manuscript',()=>{const v=outlineFixture(),book={id:'b',name:'正文.txt',text:'前文\n相遇\n后文'},outline={id:'o',name:'大纲.pcs'};v.nodes[v.root].anchors=[{id:'a',path:book.name,offset:3,end:5,quote:'相遇',prefix:'前文\n'}];outline.text=outlineText(v);const w={documents:[book,outline]},s=new DocumentService({workspace:()=>w,write:()=>{}}),value=s.outlineAnchors.open(outline),original=outline.text;s.change(book,'开场\n'+book.text,[{from:0,to:0,insert:'开场\n'}]);assert.equal(value.nodes[v.root].anchors[0].offset,6);s.save();assert.notEqual(outline.text,original);assert.equal(parseOutline(outline.text).nodes[v.root].anchors[0].offset,6);assert.equal(parseOutline(s.outlineAnchors.text(outline)).nodes[v.root].anchors[0].offset,6);s.change(book,'前文\n相遇\n后文',[{from:0,to:3,insert:''}]);assert.equal(value.nodes[v.root].anchors[0].offset,3);assert.equal(s.outlineAnchors.locate(book,value.nodes[v.root].anchors[0]).needsReview,false);s.change(book,'前文\n别离\n后文',[{from:3,to:5,insert:'别离'}]);assert.equal(s.outlineAnchors.locate(book,value.nodes[v.root].anchors[0]).needsReview,true);});
test('ambiguous quotes require review rather than silently selecting one',()=>{const w={documents:[]},s=new DocumentService({workspace:()=>w,write:()=>{}});assert.equal(s.outlineAnchors.locate({text:'相遇 相遇'},{offset:0,end:2,quote:'相遇'}).needsReview,true);assert.equal(s.outlineAnchors.locate({text:'门前相遇 庭中相遇'},{offset:0,end:2,quote:'相遇',prefix:'门前'}).offset,2);});
test('manuscript and outline save together and retain updated offsets after restart',()=>{const v=outlineFixture();v.nodes[v.root].anchors=[{id:'a',path:'正文.txt',offset:0,end:2,quote:'相遇',prefix:''}];const o={id:'o',name:'大纲.pcs',text:outlineText(v)},b={id:'b',name:'正文.txt',text:'相遇'},w={documents:[o,b]};let disk;const s=new DocumentService({workspace:()=>w,write:value=>disk=JSON.stringify(value)});s.outlineAnchors.open(o);s.change(b,'开场相遇',[{from:0,to:0,insert:'开场'}]);s.save();const restored=JSON.parse(disk);assert.equal(restored.documents[1].text,'开场相遇');assert.equal(parseOutline(restored.documents[0].text).nodes[v.root].anchors[0].offset,2);assert.equal(restored.outlineAnchorDrafts,undefined);});

test('outline anchor lookup follows path edits and replacement source',()=>{
  const outlines=outlineFixture(),a={id:'a',name:'Draft.txt',text:'First draft'},b={id:'b',name:'Other.txt',text:'Other draft'};
  outlines.nodes[outlines.root].anchors=[{id:'link',path:a.name,offset:0,end:2}];
  const outline={id:'o',name:'Outline.pcs',text:outlineText(outlines)};
  const workspace={documents:[a,b,outline]},service=new DocumentService({workspace:()=>workspace,write:()=>{}});
  const value=service.outlineAnchors.open(outline),anchor=value.nodes[outlines.root].anchors[0];
  assert.equal(service.outlineAnchors.entries(a).length,1);
  anchor.path=b.name;
  service.outlineAnchors.mark(anchor);
  service.flushOutlineAnchors();
  assert.deepEqual(service.outlineAnchors.entries(a),[]);
  assert.equal(service.outlineAnchors.entries(b)[0].anchor,anchor);
  const replacement=parseOutline(outline.text);
  replacement.nodes[outlines.root].anchors=[{id:'another',path:a.name,offset:0,end:4}];
  outline.text=outlineText(replacement);
  assert.deepEqual(service.outlineAnchors.entries(b),[]);
  assert.equal(service.outlineAnchors.entries(a)[0].anchor.id,'another');
});

test('a text-tree edit with annotations and outline links flattens its source only once',()=>{
  const value=outlineFixture(),draft={id:'draft',name:'Draft.txt',text:'Rising'};
  value.nodes[value.root].anchors=[{id:'link',path:draft.name,offset:0,end:6,quote:'Rising'}];
  const outline={id:'outline',name:'Outline.pcs',text:outlineText(value)};
  const workspace={documents:[draft,outline],annotations:{draft:[{offset:0,end:6,quote:'Rising'}]}};
  const service=new DocumentService({workspace:()=>workspace,write:()=>{}});
  service.outlineAnchors.open(outline);
  let flattened=0;
  const tree={toString(){flattened++;return 'Sun Rising';}};
  assert.ok(service.changeTree(draft,tree,[{from:0,to:0,insert:'Sun '}]));
  assert.equal(draft.text,'Sun Rising');
  assert.equal(workspace.annotations.draft[0].offset,4);
  assert.equal(parseOutline(outline.text).nodes[value.root].anchors[0].offset,4);
  assert.equal(flattened,1);
});
