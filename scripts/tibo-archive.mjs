import {readFile, writeFile, rename} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
// Keep the existing workflow entry point and checkpoint path.
const file='runtime/tibo-archive.json';
const source='https://codex-reset.com/api/forecast';
const beijing=ms=>new Date(ms+28800000).toISOString().slice(0,16).replace('T',' ');

export async function daily(state,send,save,now=Date.now(),get=fetch){
  const local=beijing(now);
  const day=local.slice(0,10);
  if(day<'2027-01-03'||local.slice(11)<'08:00'||state.forecastDay===day||state.forecastRetryAt>now) return;
  let message;
  try {
    const res=await get(source,{signal:AbortSignal.timeout(15000),redirect:'error'});
    if(!res.ok) throw Error('Forecast HTTP '+res.status);
    const data=await res.json();
    // reset_outlook includes banked credits. Only use the global forecast.
    const pct=data.probabilities?.rounded_24h;
    const at=Date.parse(data.updated_at);
    if(!Number.isFinite(pct)||pct<0||pct>100||!Number.isFinite(at)||at>now+60000||now-at>21600000)
      throw Error('Invalid or stale global forecast');
    message={title:'Codex 未来 24 小时全局重置概率：'+pct+'%',
      content:beijing(at)+' 北京时间更新\n第三方预测，不代表个人额度。\n'+source};
  } catch(err) {
    if(local.slice(11)<'10:00') throw err;
    message={title:'Codex 全局重置概率暂不可用',content:day+' 北京时间，未获得有效预测。\n'+source};
  }
  try {await send(message);}
  catch(err){
    state.forecastFailures=(state.forecastFailures||0)+1;
    state.forecastRetryAt=now+Math.min(21600000,300000*2**Math.min(state.forecastFailures-1,7));
    await save(state);
    throw err;
  }
  state.forecastDay=day;
  state.forecastRetryAt=state.forecastFailures=0;
  await save(state);
  console.log('Daily forecast accepted by PushPlus',day);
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
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  let state;
  try {state=JSON.parse(await readFile(file,'utf8'));}
  catch(e){if(e.code!=='ENOENT')throw e;state={sent:[]};}
  const save=async s=>{await writeFile(file+'.tmp',JSON.stringify(s)+'\n');await rename(file+'.tmp',file);};
  await daily(state,push,save);
}
