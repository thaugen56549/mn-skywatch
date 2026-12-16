import { onRequestGet } from './functions/api/aircraft.js';
export default { async fetch(request, env) { const url = new URL(request.url); if (url.pathname === '/api/aircraft') { if(request.method !== 'GET') return new Response('Method not allowed',{status:405}); return onRequestGet({request,env}); } if(url.pathname === '/api/route') return route(request); return env.ASSETS.fetch(request); } };

let nextLookup=0;
async function route(request){
 const url=new URL(request.url), call=(url.searchParams.get('call')||'').trim().toUpperCase();
 const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
 if(request.method!=='GET'||!/^[A-Z]{3}[A-Z0-9]{1,5}$/.test(call))return json({},400);
 const key=new Request(url.origin+'/__route_cache/'+call);
 const cache=caches.default, hit=await cache.match(key);if(hit)return json(await hit.json());
 if(Date.now()<nextLookup)return json({},429);
 nextLookup=Date.now()+15000;
 try{
 const res=await fetch('https://hexdb.io/api/v2/routes/'+call,{signal:AbortSignal.timeout(8000)});
 if(res.status!==404&&!res.ok){if(res.status===429)nextLookup=Date.now()+300000;return json({},503)}
 const d=res.ok?await res.json():{};
 const code=a=>[a?.iata,a?.icao].find(v=>typeof v==='string'&&/^[A-Z]{3,4}$/.test(v))||null;
 const data={origin:code(d.origin),destination:code(d.destination)};
 await cache.put(key,Response.json(data,{headers:{'Cache-Control':'public, max-age=86400'}}));
 return json(data);
 }catch{return json({},503)}
}
