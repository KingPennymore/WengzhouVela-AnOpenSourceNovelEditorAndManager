import test from 'node:test';
import assert from 'node:assert/strict';
import {createOutline,outlineText,parseOutline} from '../web/outline.mjs';
import {normalizeProfile,splitAliases,validAvatar,PROFILE_MAX,AVATAR_TOTAL_MAX} from '../web/character-profile.mjs';

test('alias text accepts Chinese and western separators without duplicates',()=>{
  assert.deepEqual(splitAliases('甲，乙、甲; 丙\n丁'),['甲','乙','丙','丁']);
  assert.deepEqual(splitAliases(''),[]);
});

test('custom details trim empty rows and cap their count',()=>{
  assert.deepEqual(normalizeProfile([{label:' 年龄 ',value:' 二十 '},{label:'',value:'忽略'},{label:'身份',value:''}]),[{label:'年龄',value:'二十'}]);
  const rows=Array.from({length:PROFILE_MAX+3},(_,index)=>({label:'项 '+index,value:String(index)}));
  assert.equal(normalizeProfile(rows).length,PROFILE_MAX);
});

test('portrait data only accepts embedded PNG, JPEG or WebP bytes',()=>{
  assert.equal(validAvatar('data:image/png;base64,AAAA'),true);
  assert.equal(validAvatar('data:image/jpeg;base64,AAAA'),true);
  assert.equal(validAvatar('data:image/svg+xml;base64,AAAA'),false);
  assert.equal(validAvatar('javascript:alert(1)'),false);
  assert.equal(validAvatar(''),false);
});

test('character profile fields survive an outline round trip',()=>{
  const value=createOutline('人物');
  value.relations={nodes:{'r-1':{title:'主角',children:[],role:'调查员',aliases:['阿甲','甲'],avatar:'data:image/png;base64,AAAA',profile:[{label:'年龄',value:'二十八'},{label:'弱点',value:'怕水'}]}},edges:[]};
  const parsed=parseOutline(outlineText(value));
  assert.deepEqual(parsed.relations.nodes['r-1'].role,'调查员');
  assert.deepEqual(parsed.relations.nodes['r-1'].aliases,['阿甲','甲']);
  assert.equal(parsed.relations.nodes['r-1'].avatar,'data:image/png;base64,AAAA');
  assert.deepEqual(parsed.relations.nodes['r-1'].profile,[{label:'年龄',value:'二十八'},{label:'弱点',value:'怕水'}]);
});

test('invalid character profiles are rejected',()=>{
  const base=createOutline('人物');
  base.relations={nodes:{'r-1':{title:'主角',children:[]}},edges:[]};
  for(const patch of [
    {avatar:'javascript:alert(1)'},
    {aliases:['甲',2]},
    {profile:[{label:'',value:'值'}]},
    {profile:[{label:'年龄',value:'x'.repeat(501)}]},
    {role:'x'.repeat(81)}
  ]){
    const value=structuredClone(base);
    Object.assign(value.relations.nodes['r-1'],patch);
    assert.throws(()=>parseOutline(outlineText(value)));
  }
});

test('the combined portrait budget is enforced',()=>{
  const value=createOutline('人物');
  value.relations={nodes:{'r-1':{title:'主角',children:[],avatar:'data:image/png;base64,'+'A'.repeat(AVATAR_TOTAL_MAX)}},edges:[]};
  assert.throws(()=>parseOutline(outlineText(value)));
});
