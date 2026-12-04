/**
 * 公开服务列表（前台用）
 * GET /api/services  → 只返回 public: true 的服务
 * 数据源：KV 绑定的 SERVICES / key = services
 */
export async function onRequest(context) {
  const kv = context.env.SERVICES;
  if (!kv) {
    return new Response(JSON.stringify({ error: 'KV binding missing' }), {
      status: 500,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  }
  const raw = await kv.get('services', { cacheTtl: 60 });
  let data = { services: [] };
  try { data = JSON.parse(raw || '{"services":[]}'); } catch (e) {}

  const list = (data.services || [])
    .filter((s) => s && s.public)
    .sort((a, b) => (a.order || 0) - (b.order || 0) || String(a.name).localeCompare(String(b.name)));

  // 前台只暴露渲染需要的字段
  const out = list.map((s) => ({
    id: s.id, name: s.name, url: s.url, desc: s.desc || '',
    icon: s.icon || '', color: s.color || '', group: s.group || 'business',
    probe: s.probe || '', order: s.order || 0,
  }));

  return new Response(JSON.stringify({ services: out, updated: data.updated || null }), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store, max-age=0',
      'access-control-allow-origin': '*',
    },
  });
}
