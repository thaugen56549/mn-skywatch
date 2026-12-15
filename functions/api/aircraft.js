export async function onRequestGet({request}) {
 const key = new Request(new URL('/api/aircraft',request.url));
 const cache = caches.default;
 const hit = await cache.match(key); if(hit) return hit;
 try {
  const upstream = await fetch('https://api.adsb.lol/v2/point/46.74/-96.24/90',{signal:AbortSignal.timeout(12000)});
  if(!upstream.ok) throw new Error('Upstream unavailable');
  const data=await upstream.json();
  if(!Array.isArray(data.ac)) throw new Error('Invalid feed');
  const response=Response.json({ac:data.ac},{headers:{'Cache-Control':'public, max-age=30'}});
  await cache.put(key,response.clone()); return response;
 } catch { return Response.json({error:'Aircraft feed unavailable'},{status:503,headers:{'Cache-Control':'no-store'}}); }
}
