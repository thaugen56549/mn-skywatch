const providers=[
 {name:'adsb.lol',url:'https://api.adsb.lol/v2/point/46.74/-96.24/90'},
 {name:'adsb.fi',url:'https://opendata.adsb.fi/api/v3/lat/46.74/lon/-96.24/dist/90'}
];
const SNAPSHOT_SECONDS=120;
const memoryCooldown=new Map();
let recent=null;
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const put=async(cache,key,data,seconds)=>{
 try{await cache.put(key,Response.json(data,{headers:{'Cache-Control':'public, max-age='+seconds}}))}catch{}
};
const get=async(cache,key)=>{
 try{const hit=await cache.match(key);return hit?await hit.json():null}catch{return null}
};
function retrySeconds(value){
 if(!value)return 0;
 const n=/^\d+$/.test(value)?Number(value):Math.ceil((Date.parse(value)-Date.now())/1000);
 return Number.isFinite(n)?Math.max(0,n):0;
}
function keyShape(key){
 if(!key)return 'missing';
 if(!key.startsWith('sk-lol-'))return 'unexpected prefix';
 if(!/^[\x21-\x7e]+$/.test(key)||/["'<>]/.test(key))return 'invalid characters or multiple lines';
 return 'plausible (not verified)';
}
function connectionReason(error,stage){
 const msg=String(error?.message||'').toLowerCase();
 if(error?.name==='TimeoutError'||error?.name==='AbortError'||/timed? ?out|timeout/.test(msg))return 'timeout';
 if(/header|byte string|bytestring|invalid character/.test(msg))return 'invalid HTTP header';
 if(/dns|resolve|enotfound|eai_again/.test(msg))return 'DNS resolution failure';
 if(/tls|ssl|certificate|handshake/.test(msg))return 'TLS connection failure';
 if(/connection refused|econnrefused/.test(msg))return 'connection refused';
 if(/connection reset|econnreset|socket hang up|disconnected/.test(msg))return 'connection reset';
 if(/network connection lost/.test(msg))return 'network connection lost';
 if(/network|fetch failed|internal error/.test(msg))return 'upstream network failure';
 if(['redirect blocked','redirect limit','missing redirect location'].includes(msg))return msg;
 return stage==='network'?(error?.name==='TypeError'?'network TypeError':'upstream connection failure'):stage;
}
async function fetchFeed(provider,headers){
 const original=new URL(provider.url);
 let url=original;
 for(let hop=0;hop<3;hop++){
 const res=await fetch(url.href,{headers,redirect:'manual',signal:AbortSignal.timeout(10000)});
 if(![301,302,303,307,308].includes(res.status))return res;
 const location=res.headers.get('Location');
 if(!location)throw Error('missing redirect location');
 const target=new URL(location,url);
 if(target.origin!==original.origin||target.username||target.password)throw Error('redirect blocked');
 url=target;
 }
 throw Error('redirect limit');
}
export async function onRequestGet({request,env={}}) {
 const cache=caches.default, key=new Request(new URL('/__aircraft_snapshot_v3',request.url));
 const apiKey=typeof env.ADSB_API_KEY==='string'?env.ADSB_API_KEY.trim():'';
 const keyConfigured=!!apiKey, keyFormat=keyShape(apiKey);
 if(recent&&Date.now()-recent.fetchedAt<SNAPSHOT_SECONDS*1000)return reply({...recent,keyConfigured,keyFormat});
 const hit=await get(cache,key);
 if(hit&&Array.isArray(hit.ac)&&Date.now()-hit.fetchedAt<SNAPSHOT_SECONDS*1000){recent=hit;return reply({...hit,keyConfigured,keyFormat})}
 const errors=[];
 for(const provider of providers){
 const authenticated=provider.name==='adsb.lol'&&keyConfigured;
 if(authenticated&&keyFormat!=='plausible (not verified)'){
 errors.push({provider:provider.name,status:'secret format invalid',reason:keyFormat});continue;
 }
 const mode=provider.name+(authenticated?'-keyed':'');
 const cooldown=new Request(new URL('/__feed_cooldown_v3/'+mode,request.url));
 const stored=await get(cache,cooldown), local=memoryCooldown.get(mode);
 const active=(local?.until||0)>(stored?.until||0)?local:stored;
 if(active?.until>Date.now()){
 errors.push({provider:provider.name,status:'cooldown',reason:active.reason??'previous failure (not recorded)',retryAt:new Date(active.until).toISOString(),retryInSeconds:Math.ceil((active.until-Date.now())/1000)});continue;
 }
 const pause=async(seconds,reason)=>{
 const info={until:Date.now()+seconds*1000,reason};
 memoryCooldown.set(mode,info);
 await put(cache,cooldown,info,seconds);
 };
 let stage='network';
 try{
 stage='header construction';
 const headers=new Headers({Accept:'application/json'});
 if(authenticated)headers.set('x-api-key',apiKey);
 stage='network';
 const upstream=await fetchFeed(provider,headers);
 if(!upstream.ok){
 errors.push({provider:provider.name,status:upstream.status});
 const minimum=[401,403,429].includes(upstream.status)?1800:240;
 await pause(Math.max(minimum,retrySeconds(upstream.headers.get('Retry-After'))),upstream.status);
 continue;
 }
 stage='invalid response';
 const data=await upstream.json();if(!Array.isArray(data.ac))throw Error('Invalid feed');
 recent={ac:data.ac,fetchedAt:Date.now(),provider:provider.name,authenticated};
 await put(cache,key,recent,SNAPSHOT_SECONDS);
 return reply({...recent,keyConfigured,keyFormat,errors});
 }catch(e){
 const reason=connectionReason(e,stage);
 errors.push({provider:provider.name,status:reason});await pause(240,reason);
 }
 }
 return reply({error:'Aircraft feed unavailable',keyConfigured,keyFormat,errors},503);
}
