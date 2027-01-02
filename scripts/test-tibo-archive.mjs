import assert from 'node:assert/strict';
import {collect,deliver} from './tibo-archive.mjs';
const post={id:'2138805081932001443',text:'Hello',is_reply:true,published_at:'2027-01-01T01:02:00Z',first_seen_at:'2027-01-02T04:00:00Z'};
const added=await collect(async url=>{
 const offset=Number(new URL(url).searchParams.get('offset'));
 return Response.json({available:true,handle:'thsottiaux',offset,items:offset?[post]:[post,{...post,id:'2138805081932001444',first_seen_at:post.published_at}],next_offset:offset?null:2,total:3});
});
assert.deepEqual(added,[post]);
const state={sent:[]},sent=[];
await assert.rejects(deliver(added,state,async()=>{throw Error('test')},()=>{},0));
assert.equal(state.sent.length,0);
for(const t of [1,400000,500000]) await deliver(added,state,msg=>sent.push(msg),()=>{},t);
assert.equal(sent.length,1);
assert.match(sent[0].title,/新回复/);
assert.match(sent[0].content,/09:02:00/);
