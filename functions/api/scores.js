/* Holy Arcade · ranking online (Cloudflare Pages Functions + KV)
   Necesita un KV namespace enlazado al proyecto con el nombre de variable HOLY_SCORES.
   GET  /api/scores            -> { top:[{n,s,b,d}] }  (top 20)
   POST /api/scores {n,s,b,t}  -> { rank, top }
   DELETE /api/scores {n,s}    -> borra una entrada (cabecera X-Admin-Key = variable ADMIN_KEY)          */

const KEEP = 50, SHOW = 20;
const BAD = ['puta','puto','mierda','polla','cono','joder','nazi','hitler','pene','verga','cabron','maricon','zorra','follar','gilipollas','subnormal','retrasado','fuck','shit','bitch','dick','cunt','nigger','nigga','whore','merde','salope','connard','pute','encule','batard','kaka','txortan'];

const json = (obj, status = 200, extra = {}) => new Response(JSON.stringify(obj), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra }
});

function cleanName(raw){
  let n = String(raw || '').normalize('NFKC').toUpperCase()
    .replace(/[^A-Z0-9ÑÇÁÉÍÓÚÜ _.\-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 12);
  if(n.length < 2) return null;
  const flat = n.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't')
    .replace(/[^a-zñ]/g, '');
  if(BAD.some(w => flat.includes(w))) return null;
  return n;
}

async function readTop(env){
  try{ return (await env.HOLY_SCORES.get('top', { type: 'json' })) || []; }catch(e){ return []; }
}

export async function onRequestGet({ env }){
  if(!env.HOLY_SCORES) return json({ error: 'no-kv' }, 503);
  const top = await readTop(env);
  return json({ top: top.slice(0, SHOW) }, 200, { 'Cache-Control': 'public, max-age=10' });
}

export async function onRequestPost({ request, env }){
  if(!env.HOLY_SCORES) return json({ error: 'no-kv' }, 503);
  // solo desde la propia web
  const origin = request.headers.get('Origin');
  if(origin && new URL(origin).host !== new URL(request.url).host) return json({ error: 'origin' }, 403);

  const ip = request.headers.get('CF-Connecting-IP') || 'anon';
  const rlKey = 'rl:' + ip;
  if(await env.HOLY_SCORES.get(rlKey)) return json({ error: 'slow' }, 429);

  let body;
  try{ body = await request.json(); }catch(e){ return json({ error: 'bad' }, 400); }
  const n = cleanName(body.n);
  if(!n) return json({ error: 'name' }, 400);
  const s = Math.floor(Number(body.s)), b = Math.floor(Number(body.b)), t = Math.floor(Number(body.t));
  if(!(s > 0 && s < 1e6 && b >= 0 && b < 10000 && t >= 5000 && t < 6 * 3600e3)) return json({ error: 'bad' }, 400);
  // plausibilidad: nadie hace más de ~450 puntos por segundo de media
  if(s > (t / 1000) * 450 + 800) return json({ error: 'bad' }, 400);

  await env.HOLY_SCORES.put(rlKey, '1', { expirationTtl: 60 });

  let top = await readTop(env);
  const entry = { n, s, b, d: new Date().toISOString().slice(0, 10) };
  top.push(entry);
  top.sort((x, y) => y.s - x.s || (x.d < y.d ? -1 : 1));
  const rank = top.indexOf(entry) + 1;
  top = top.slice(0, KEEP);
  await env.HOLY_SCORES.put('top', JSON.stringify(top));
  return json({ rank: rank <= KEEP ? rank : 0, top: top.slice(0, SHOW) });
}

export async function onRequestDelete({ request, env }){
  if(!env.HOLY_SCORES || !env.ADMIN_KEY) return json({ error: 'off' }, 403);
  if(request.headers.get('X-Admin-Key') !== env.ADMIN_KEY) return json({ error: 'auth' }, 403);
  let body; try{ body = await request.json(); }catch(e){ return json({ error: 'bad' }, 400); }
  let top = await readTop(env);
  const before = top.length;
  top = top.filter(e => !(e.n === String(body.n || '').toUpperCase() && (body.s == null || e.s === Number(body.s))));
  await env.HOLY_SCORES.put('top', JSON.stringify(top));
  return json({ removed: before - top.length, top: top.slice(0, SHOW) });
}
