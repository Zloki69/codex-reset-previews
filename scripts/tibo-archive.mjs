import {readFile, writeFile, rename} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const source='https://www.codexreset-news.com/api/v1/tibo/history';
const page='https://www.codexreset-news.com/tibo?lang=en';
const file='runtime/tibo-archive.json';
// Use archive ingestion time, including posts collected after their publication date.
const start=Date.parse('2027-01-02T02:55:12Z');
export async function collect(get=fetch){
  const posts=new Map();
  let offset=0;
  for(let n=0;n<100;n++){
    const res=await get(source+'?limit=100&offset='+offset,{signal:AbortSignal.timeout(20000)});
    if(!res.ok) throw Error('Archive HTTP '+res.status);
    const data=await res.json();
    if(data.handle!=='thsottiaux'||!data.available||data.offset!==offset||!data.items?.length) throw Error('Invalid archive page');
    for(const p of data.items){
      if(!/^\d{15,22}$/.test(p.id)||typeof p.text!=='string'||!Number.isFinite(Date.parse(p.published_at))) throw Error('Invalid Tibo post');
      if(Date.parse(p.first_seen_at||p.published_at)>start) posts.set(p.id,p);
    }
    if(data.next_offset==null){
      if(offset+data.items.length<data.total) throw Error('Short archive response');
      return [...posts.values()].sort((a,b)=>Date.parse(a.published_at)-Date.parse(b.published_at));
    }
    if(!(data.next_offset>offset)) throw Error('Invalid archive pagination');
    offset=data.next_offset;
  }
  throw Error('Archive pagination limit reached');
}
export function format(p){
  const date=new Date(Date.parse(p.published_at)+28800000).toISOString().slice(0,19).replace('T',' ');
  const zh=p.translations?.['zh-CN'];
  const title='Tibo · '+(p.is_reply?'新回复':'新帖')+' · '+date.slice(5,16);
  const content=[date+' 北京时间',zh&&zh!==p.text?'归档译文：'+zh:'',p.text,'https://x.com/thsottiaux/status/'+p.id,page,'Data: codex-reset.com'].filter(Boolean).join('\n\n');
  return {title,content};
}
async function push(msg){
  const token=process.env.PUSHPLUS_TOKEN?.trim();
  if(!token) throw Error('Missing PUSHPLUS_TOKEN');
  const callbackUrl=process.env.PUSHPLUS_CALLBACK_URL?.trim();
  if(callbackUrl && !/^https:\/\//.test(callbackUrl)) throw Error('Expected HTTPS callback');
  const r=await fetch('https://www.pushplus.plus/send',{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),headers:{'Content-Type':'application/json'},body:JSON.stringify({token,...msg,template:'txt',channel:'wechat',callbackUrl})});
  if(!r.ok) throw Error('PushPlus HTTP '+r.status);
  const {code,data}=await r.json();
  const receipt=Array.isArray(data)?data.find(x=>x?.channel==='wechat'&&x.code===200)?.shortCode:typeof data==='string'?data:data?.shortCode;
  if(code!==200||(data?.code!=null&&data.code!==200)||typeof receipt!=='string'||!receipt.trim()) throw Error('PushPlus did not accept message. Code '+Number(code));
}
export async function deliver(posts,state,send,save,now=Date.now()){
  const done=new Set(state.sent);
  for(const p of posts){
    if(done.has(p.id)) continue;
    if(state.retryAt>now) break;
    try {await send(format(p));}
    catch(err){
      state.failures=(state.failures||0)+1;
      state.retryAt=now+Math.min(21600000,300000*2**Math.min(state.failures-1,7));
      await save(state);
      throw err;
    }
    done.add(p.id);
    state.sent.push(p.id);
    state.retryAt=state.failures=0;
    await save(state);
    console.log('Accepted by PushPlus',p.id);
  }
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  let state;
  try {state=JSON.parse(await readFile(file,'utf8'));}
  catch(e){if(e.code!=='ENOENT')throw e;state={sent:[]};}
  const save=async s=>{await writeFile(file+'.tmp',JSON.stringify(s)+'\n');await rename(file+'.tmp',file);};
  const posts=await collect();
  await deliver(posts,state,push,save);
  await save(state);
}
