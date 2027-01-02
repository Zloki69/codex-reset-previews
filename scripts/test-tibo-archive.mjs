import assert from 'node:assert/strict';
import {daily} from './tibo-archive.mjs';
const now=Date.parse('2027-01-03T00:00:00Z');
const state={sent:['old']},sent=[];
const run=(time,pct=11,at=time,send=m=>sent.push(m))=>daily(state,send,()=>{},time,
  async()=>Response.json({updated_at:new Date(at),probabilities:{rounded_24h:pct},
    reset_outlook:{probabilities:{rounded_24h:46}}}));
await run(now-1);
assert.equal(sent.length,0);
await assert.rejects(run(now,null));
await assert.rejects(run(now,11,now-7*3600000));
await assert.rejects(run(now,11,now,()=>{throw Error('failed')}));
await run(now+1000);
assert.equal(sent.length,0);
await run(now+300000);
await run(now+600000);
assert.equal(sent.length,1);
assert.match(sent[0].title,/11%/);
assert.match(sent[0].content,/08:05/);
await run(now+86400000,0);
assert.match(sent[1].title,/：0%/);
await run(now+2*86400000+7200000,null);
assert.match(sent[2].title,/暂不可用/);
assert.deepEqual(state.sent,['old']);
