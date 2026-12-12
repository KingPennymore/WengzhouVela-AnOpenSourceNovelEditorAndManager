import test from 'node:test';
import assert from 'node:assert/strict';
import {createVela,parseVela,rewriteVelaFiles,velaText} from '../web/vela.mjs';
import {matchesWorkbenchShortcut,readWorkbench,withWorkbench,workbenchSourceTree,WORKBENCH_EXTENSION} from '../web/workbench-config.mjs';
import {maxWritingPanes,serialWritingSession,writingPlacement,writingSession} from '../web/workbench-session.mjs';

const setup=()=>({
  version:1,
  futureOption:{keep:true},
  pageGroups:{reference:[{id:'lore',path:'设定/人物.gly',pluginData:5}]},
  quickSlots:{leading:'reference'},
  presets:{
    writing:{
      name:'Writing',
      tree:{
        type:'split',axis:'horizontal',ratio:.65,
        first:{type:'page',id:'draft',path:'正文.txt'},
        second:{type:'tabs',group:'reference'},
      },
      focus:'draft',
      narrow:'tabs',
    },
  },
  startup:{preset:'writing',restoreSessionFirst:false},
  bindings:{'Alt+Mod+2':{command:'workbench.openPreset',preset:'writing'}},
  gestures:{enabled:true,sensitivity:.7},
});

test('version 3 .vela keeps the workbench extension and other namespaces while normalizing the runtime model',()=>{
  const base={...createVela('Book'),extensions:{'foreign.feature':{keep:'this'}}};
  const source=setup();
  const text=velaText(withWorkbench(base,source));
  const config=parseVela(text),runtime=readWorkbench(config);
  assert.deepEqual(config.extensions[WORKBENCH_EXTENSION],source);
  assert.deepEqual(config.extensions['foreign.feature'],{keep:'this'});
  assert.deepEqual(runtime.presets.writing,{
    name:'Writing',layout:'master',ratio:.65,focus:'draft',panes:[
      {id:'draft',pages:[{id:'draft',path:'正文.txt'}]},
      {id:'reference',pages:[{id:'lore',path:'设定/人物.gly'}]},
    ],
    tree:{type:'split',axis:'horizontal',ratio:.65,first:{type:'pane',id:'draft'},second:{type:'pane',id:'reference'}},
  });
  assert.deepEqual(runtime.quickSlots,{leading:'reference'});
  assert.deepEqual(runtime.startup,{preset:'writing',restoreSessionFirst:false});
  assert.deepEqual(runtime.bindings,{'Mod+Alt+2':{command:'workbench.openPreset',preset:'writing'}});
  assert.deepEqual(runtime.gestures,{enabled:true,sensitivity:.7});
  const {tree,panes,name,focus,layout,ratio}=runtime.presets.writing;
  const rewritten={...source,presets:{writing:{name,focus,layout,ratio,tree:workbenchSourceTree(tree,panes)}}};
  assert.deepEqual(readWorkbench(withWorkbench(base,rewritten)).presets,runtime.presets);
  assert.deepEqual(withWorkbench(config,undefined).extensions,base.extensions);
  assert.deepEqual(readWorkbench(parseVela(velaText(base))).gestures,{enabled:false,sensitivity:.5});
});

test('stored pane selection, focus, floats and the temporary group normalize together',()=>{
  const source=setup();
  source.temporary='reference';
  source.presets.writing={
    name:'Writing with a float',layout:'floating',ratio:.5,focus:'other',
    panes:[
      {id:'main',pages:[{id:'draft',path:'正文.txt'}]},
      {
        id:'ref',pages:[{id:'lore',path:'设定/人物.gly'},{id:'other',path:'设定/地图.vlmp'}],
        position:{x:.75,y:.5},floating:true,
      },
    ],
  };
  const value=readWorkbench(withWorkbench(createVela('Book'),source));
  assert.equal(value.presets.writing.focus,'ref');
  assert.deepEqual(value.presets.writing.panes[1].position,{x:.75,y:.5});
  assert.equal(value.presets.writing.panes[1].selected,'other');
  assert.equal(value.temporary,'reference');
});

test('nested split axes and proportions survive normalization and re-serialization',()=>{
  const source=setup();
  const root=source.presets.writing.tree;
  root.second={
    type:'split',axis:'vertical',ratio:.4,first:root.second,
    second:{type:'page',id:'notes',path:'笔记.txt'},
  };
  const {tree,panes}=readWorkbench(withWorkbench(createVela('Book'),source)).presets.writing;
  assert.equal(tree.axis,'horizontal');
  assert.deepEqual(tree.second,{
    type:'split',axis:'vertical',ratio:.4,first:{type:'pane',id:'reference'},second:{type:'pane',id:'notes'},
  });
  assert.equal(workbenchSourceTree(tree,panes).second.second.pages[0].path,'笔记.txt');
});

test('unsafe paths, unbounded layouts, missing targets and unknown commands cannot become workbench actions',()=>{
  const changes=[
    source=>{source.pageGroups.reference[0].path='../secret.txt';},
    source=>{source.pageGroups.reference[0].path='C:/secret.txt';},
    source=>{source.pageGroups.reference[0].path='https://example.org/test';},
    source=>{source.pageGroups.reference[0].path='/secret.txt';},
    source=>{source.pageGroups.reference[0].workspaceRoot='true';},
    source=>{Object.assign(source.pageGroups.reference[0],{path:'../secret.txt',workspaceRoot:true});},
    source=>{source.pageGroups.reference.push({id:'lore',path:'x.txt'});},
    source=>{source.presets.writing.tree.second.group='missing';},
    source=>{let tree=source.presets.writing.tree;for(let i=0;i<10;i++)tree={type:'split',axis:'horizontal',first:tree,second:{type:'page',id:`p-${i}`,path:'x.txt'}};source.presets.writing.tree=tree;},
    source=>{source.startup.preset='missing';},
    source=>{source.temporary='missing';},
    source=>{source.bindings['Alt+Mod+2'].command='plugin.execute';},
    source=>{source.bindings['Mod+Alt+2']={command:'workbench.quickLeading'};},
    source=>{source.bindings.t={command:'workbench.quickLeading'};},
    source=>{source.gestures.sensitivity=10;},
  ];
  for(const change of changes){
    const source=setup();
    change(source);
    assert.throws(()=>withWorkbench(createVela('Book'),source));
  }
  const config=createVela('Book');
  config.extensions={[WORKBENCH_EXTENSION]:{version:999}};
  assert.throws(()=>parseVela(JSON.stringify(config)),/version/);
});

test('workbench shortcuts match exact modifier sets and accept space',()=>{
  assert.ok(matchesWorkbenchShortcut({key:'2',altKey:true,ctrlKey:true},'Mod+Alt+2'));
  assert.ok(matchesWorkbenchShortcut({key:'2',altKey:true,metaKey:true},'Alt+Mod+2'));
  assert.ok(matchesWorkbenchShortcut({key:' ',altKey:true},'Alt+Space'));
  assert.equal(matchesWorkbenchShortcut({key:'2',altKey:true,ctrlKey:true,shiftKey:true},'Mod+Alt+2'),false);
  assert.equal(matchesWorkbenchShortcut({key:'A'},'a'),false);
});

test('renaming a workbench file follows it and deleting it leaves the reference repairable',()=>{
  const config=withWorkbench(createVela('Book'),setup());
  const before={documents:[
    {id:'config',name:'.vela',path:'Book/.vela',text:velaText(config)},
    {id:'novel',name:'正文.txt',path:'Book/正文.txt',text:'Story'},
  ]};
  const after=structuredClone(before);
  after.documents[1].name='新正文.txt';
  after.documents[1].path='Book/新正文.txt';
  rewriteVelaFiles(before,after,'move','Book/正文.txt','Book/新正文.txt');
  const moved=readWorkbench(parseVela(after.documents[0].text));
  assert.deepEqual(moved.presets.writing.panes[0],{id:'draft',pages:[{id:'draft',path:'新正文.txt'}]});
  const deleted={documents:[structuredClone(after.documents[0])]};
  rewriteVelaFiles(after,deleted,'delete','Book/新正文.txt');
  assert.equal(readWorkbench(parseVela(deleted.documents[0].text)).presets.writing.panes[0].pages[0].path,'新正文.txt');
});

test('workspace-root references follow cross-work renames and blank preset panes remain blank',()=>{
  const source=setup();
  const outside={id:'external',path:'Other/Notes.md',workspaceRoot:true};
  source.pageGroups.reference.push(outside);
  source.presets.writing={
    layout:'master',focus:'draft',
    panes:[{id:'draft',pages:[{id:'draft',path:'正文.txt'}]},{id:'blank',pages:[]}],
  };
  const base=withWorkbench(createVela('Book'),source);
  const before={documents:[{id:'config',name:'.vela',path:'Book/.vela',text:velaText(base)}]};
  const after=structuredClone(before);
  rewriteVelaFiles(before,after,'move','Other','Renamed');
  const runtime=readWorkbench(parseVela(after.documents[0].text));
  assert.deepEqual(runtime.pageGroups.reference[1],{...outside,path:'Renamed/Notes.md'});
  assert.deepEqual(runtime.presets.writing.panes[1],{id:'blank',pages:[]});
});

test('four pane placement keeps main upper-left and adds right, lower-right, then lower-left',()=>{
  assert.equal(maxWritingPanes,4);
  const panes=['main','right','lower-right','lower-left'].map((id,index)=>({id,docId:index===0?'draft':null,tabs:[]}));
  const leaf=id=>({type:'pane',id});
  const split=(axis,ratio,first,second)=>({type:'split',axis,ratio,first,second});
  assert.deepEqual(writingPlacement(panes.slice(0,2)),
    split('horizontal',.5,leaf('main'),leaf('right')));
  assert.deepEqual(writingPlacement(panes.slice(0,3)),
    split('horizontal',.5,leaf('main'),split('vertical',.5,leaf('right'),leaf('lower-right'))));
  assert.deepEqual(writingPlacement(panes),
    split('horizontal',.5,split('vertical',.5,leaf('main'),leaf('lower-left')),
      split('vertical',.5,leaf('right'),leaf('lower-right'))));
  const session=writingSession({panes,activeId:'right',mode:'master'},'draft',new Set(['draft']));
  assert.equal(session.activeId,'right');
  assert.equal(serialWritingSession(session).panes[1].docId,null,'restoring an active blank pane does not insert the hidden editor document');
});
