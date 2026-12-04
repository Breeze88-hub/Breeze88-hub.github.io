/**
 * 服务清单读写（后台用，受 Cloudflare Access 保护：xcoco.cc/admin-api）
 *
 * GET    /admin-api/services           → 全部服务（含自用）
 * POST   /admin-api/services           → 新增一条（body 为服务对象）
 * PUT    /admin-api/services?id=xxx    → 更新一条
 * DELETE /admin-api/services?id=xxx    → 删除一条
 */
const KEY = 'services';

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

async function load(kv) {
  try { return JSON.parse((await kv.get(KEY, { cacheTtl: 60 })) || '{"services":[]}'); }
  catch (e) { return { services: [] }; }
}

async function save(kv, data) {
  data.updated = new Date().toISOString();
  await kv.put(KEY, JSON.stringify(data));
}

function clean(body) {
  const s = {
    id: String(body.id || '').trim(),
    name: String(body.name || '').trim(),
    url: String(body.url || '').trim(),
    probe: String(body.probe || '').trim(),
    desc: String(body.desc || '').trim(),
    icon: String(body.icon || '').trim().slice(0, 4) || '·',
    color: String(body.color || 'i-web').trim(),
    group: ['business', 'ops', 'bot', 'other'].includes(body.group) ? body.group : 'other',
    public: !!body.public,
    order: Number.isFinite(+body.order) ? +body.order : 100,
  };
  if (!s.id) s.id = 'svc-' + Math.random().toString(36).slice(2, 8);
  return s;
}

export async function onRequestGet(context) {
  const kv = context.env.SERVICES;
  if (!kv) return json({ error: 'KV binding missing' }, 500);
  const data = await load(kv);
  const list = (data.services || []).sort(
    (a, b) => (a.order || 0) - (b.order || 0) || String(a.name).localeCompare(String(b.name)));
  return json({ services: list, updated: data.updated || null, count: list.length });
}

export async function onRequestPost(context) {
  const kv = context.env.SERVICES;
  if (!kv) return json({ error: 'KV binding missing' }, 500);
  let body;
  try { body = await context.request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
  const data = await load(kv);
  const s = clean(body);
  if (!s.name || !s.url) return json({ error: 'name 和 url 必填' }, 400);
  if ((data.services || []).some((x) => x.id === s.id)) return json({ error: 'id 已存在' }, 409);
  data.services = [...(data.services || []), s];
  await save(kv, data);
  return json({ ok: true, service: s, count: data.services.length });
}

export async function onRequestPut(context) {
  const kv = context.env.SERVICES;
  if (!kv) return json({ error: 'KV binding missing' }, 500);
  const id = new URL(context.request.url).searchParams.get('id');
  if (!id) return json({ error: '缺少 id' }, 400);
  let body;
  try { body = await context.request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
  const data = await load(kv);
  const idx = (data.services || []).findIndex((x) => x.id === id);
  if (idx < 0) return json({ error: 'not found' }, 404);
  const merged = clean({ ...data.services[idx], ...body, id });
  data.services[idx] = merged;
  await save(kv, data);
  return json({ ok: true, service: merged });
}

export async function onRequestDelete(context) {
  const kv = context.env.SERVICES;
  if (!kv) return json({ error: 'KV binding missing' }, 500);
  const id = new URL(context.request.url).searchParams.get('id');
  if (!id) return json({ error: '缺少 id' }, 400);
  const data = await load(kv);
  const before = (data.services || []).length;
  data.services = (data.services || []).filter((x) => x.id !== id);
  if (data.services.length === before) return json({ error: 'not found' }, 404);
  await save(kv, data);
  return json({ ok: true, count: data.services.length });
}
