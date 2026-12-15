export async function onRequestGet({request}) {
 const key = new Request(new URL('/api/aircraft',request.url));
 try { const hit = await caches.default.match(key); if(hit) return hit; } catch(e) { console.warn('Cache read',String(e)); }
 let stage='fetch';
 try {
  const upstream = await fetch('https://api.adsb.lol/v2/point/46.74/-96.24/90',{headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000)});
  if(!upstream.ok) return Response.json({error:'Aircraft feed unavailable',stage:'upstream HTTP',status:upstream.status},{status:503,headers:{'Cache-Control':'no-store'}});
  stage='parse'; const data=await upstream.json();
  if(!Array.isArray(data.ac)) throw new Error('Invalid feed');
  const response=Response.json({ac:data.ac},{headers:{'Cache-Control':'public, max-age=30'}});
  try { await caches.default.put(key,response.clone()); } catch(e) { console.warn('Cache write',String(e)); }
  return response;
 } catch(e) { console.error(stage,String(e)); return Response.json({error:'Aircraft feed unavailable',stage,detail:String(e).slice(0,200)},{status:503,headers:{'Cache-Control':'no-store'}}); }
}
