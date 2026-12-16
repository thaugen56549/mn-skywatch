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
export async function onRequestGet({request,env={}}) {
 const cache=caches.default, key=new Request(new URL('/__aircraft_snapshot_v3',request.url));
 const apiKey=typeof env.ADSB_API_KEY==='string'?env.ADSB_API_KEY.trim():'';
 if(recent&&Date.now()-recent.fetchedAt<SNAPSHOT_SECONDS*1000)return reply(recent);
 const hit=await get(cache,key);
 if(hit&&Array.isArray(hit.ac)&&Date.now()-hit.fetchedAt<SNAPSHOT_SECONDS*1000){recent=hit;return reply(hit)}
 const errors=[];
 for(const provider of providers){
 const authenticated=provider.name==='adsb.lol'&&!!apiKey;
 const mode=provider.name+(authenticated?'-keyed':'');
 const cooldown=new Request(new URL('/__feed_cooldown_v3/'+mode,request.url));
 const stored=await get(cache,cooldown);
 if(Math.max(memoryCooldown.get(mode)||0,stored?.until||0)>Date.now()){
 errors.push({provider:provider.name,status:'cooldown'});continue;
 }
 // Set a short local gate before fetching to reduce simultaneous cache misses.
 memoryCooldown.set(mode,Date.now()+SNAPSHOT_SECONDS*1000);
 const pause=async seconds=>{
 const until=Date.now()+seconds*1000;
 memoryCooldown.set(mode,until);
 await put(cache,cooldown,{until},seconds);
 };
 try{
 const headers={Accept:'application/json'};
 if(authenticated)headers['x-api-key']=apiKey;
 // Never forward the key to another domain, including through redirects.
 const upstream=await fetch(provider.url,{headers,redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!upstream.ok){
 errors.push({provider:provider.name,status:upstream.status});
 const minimum=[401,403,429].includes(upstream.status)?1800:240;
 await pause(Math.max(minimum,retrySeconds(upstream.headers.get('Retry-After'))));
 continue;
 }
 const data=await upstream.json();if(!Array.isArray(data.ac))throw Error('Invalid feed');
 recent={ac:data.ac,fetchedAt:Date.now(),provider:provider.name,authenticated};
 await put(cache,key,recent,SNAPSHOT_SECONDS);
 return reply(recent);
 }catch{
 errors.push({provider:provider.name,status:'feed error'});await pause(240);
 }
 }
 return reply({error:'Aircraft feed unavailable',errors},503);
}
