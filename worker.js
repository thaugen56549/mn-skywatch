import { onRequestGet } from './functions/api/aircraft.js';
export default { async fetch(request, env) { const url = new URL(request.url); if (url.pathname === '/api/aircraft') { if(request.method !== 'GET') return new Response('Method not allowed',{status:405}); return onRequestGet({request}); } return env.ASSETS.fetch(request); } };
