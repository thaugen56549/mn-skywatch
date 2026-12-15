export async function onRequestGet({request}) {
 const key = new Request(new URL('/api/aircraft',request.url));
 try { const hit = await caches.default.match(key); if(hit) return hit; } catch(e) { console.warn('Cache read',String(e)); }
 let stage='fetch';
 try {
  const upstream = await fetch('https://api.adsb.lol/v2/point/46.74/-96.24/90',{headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000)});
  if(!upstream.ok) return Response.json({error:'Aircraft feed unavailable',stage:'upstream HTTP',status:upstream.status},{status:503,headers:{'Cache-Control':'no-store'}});
  stage='parse'; const data=await upstream.json();
  if(!Array.isArray(data.ac)) throw new Error('Invalid feed');
  const ac=data.ac;
  try {
   const planes=ac.filter(q=>/^[A-Z]{3}[0-9][A-Z0-9]*$/.test(q.flight?.trim()||'')&&Number.isFinite(q.lat)&&Number.isFinite(q.lon)).slice(0,100).map(q=>({callsign:q.flight.trim(),lat:q.lat,lng:q.lon}));
   if(planes.length){const res=await fetch('https://api.adsb.lol/api/0/routeset',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({planes}),signal:AbortSignal.timeout(4000)});if(res.ok){const rows=await res.json();if(Array.isArray(rows)){const routes=new Map(rows.filter(x=>x.plausible===true&&x._airports?.length===2).map(x=>[x.callsign,x._airports.map(a=>({code:a.iata||a.icao,city:a.location}))]));for(const q of ac){const route=routes.get(q.flight?.trim());if(route)q.skyRoute=route;}}}}
  } catch(e){console.warn('Optional route lookup',String(e));}
  const response=Response.json({ac,fetchedAt:Date.now()},{headers:{'Cache-Control':'public, max-age=240'}});
  try { await caches.default.put(key,response.clone()); } catch(e) { console.warn('Cache write',String(e)); }
  return response;
 } catch(e) { console.error(stage,String(e)); return Response.json({error:'Aircraft feed unavailable',stage,detail:String(e).slice(0,200)},{status:503,headers:{'Cache-Control':'no-store'}}); }
}
