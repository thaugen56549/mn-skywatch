const providers=[
 {name:'adsb.lol',url:'https://api.adsb.lol/v2/point/46.74/-96.24/90'},
 {name:'adsb.fi',url:'https://opendata.adsb.fi/api/v3/lat/46.74/lon/-96.24/dist/90'}
];
export async function onRequestGet({request}) {
 const cache=caches.default, key=new Request(new URL('/__aircraft_snapshot_v2',request.url));
 try{const hit=await cache.match(key);if(hit)return hit}catch(e){console.warn('Cache read',String(e))}
 const errors=[];
 for(const provider of providers){
 const cooldown=new Request(new URL('/__feed_cooldown/'+provider.name,request.url));
 try{
 if(await cache.match(cooldown)){errors.push({provider:provider.name,status:'cooldown'});continue}
 const upstream=await fetch(provider.url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000)});
 if(!upstream.ok){
 errors.push({provider:provider.name,status:upstream.status});
 const retry=upstream.headers.get('Retry-After'), seconds=retry&&/^\d+$/.test(retry)?Number(retry):retry?Math.ceil((Date.parse(retry)-Date.now())/1000):0;
 await cache.put(cooldown,new Response('cooldown',{headers:{'Cache-Control':'public, max-age='+Math.max(upstream.status===429?1800:240,Number.isFinite(seconds)?seconds:0)}})).catch(()=>{});
 continue;
 }
 const data=await upstream.json();if(!Array.isArray(data.ac))throw Error('Invalid feed');
 const response=Response.json({ac:data.ac,fetchedAt:Date.now(),provider:provider.name},{headers:{'Cache-Control':'public, max-age=240'}});
 await cache.put(key,response.clone()).catch(()=>{});return response;
 }catch(e){errors.push({provider:provider.name,status:String(e).slice(0,120)});await cache.put(cooldown,new Response('cooldown',{headers:{'Cache-Control':'public, max-age=240'}})).catch(()=>{})}
 }
 return Response.json({error:'Aircraft feed unavailable',errors},{status:503,headers:{'Cache-Control':'no-store'}});
}
