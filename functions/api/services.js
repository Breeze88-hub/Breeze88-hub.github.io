/**
 * 公开服务列表（前台用）
 * GET /api/services → 只返回 is_public = 1 的服务
 * 数据源：D1（绑定变量 DB，表 services）
 *
 * 用 D1 而不是 KV：KV 写入后全球同步要几分钟，D1 读主库是强一致的。
 */
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store, max-age=0',
      'access-control-allow-origin': '*',
    },
  });

export async function onRequest(context) {
  const db = context.env.DB;
  if (!db) return json({ error: 'D1 binding missing' }, 500);

  const { results } = await db
    .prepare('SELECT id,name,url,probe,descr,icon,color,grp,ord FROM services WHERE is_public = 1 ORDER BY ord, name')
    .all();

  const services = (results || []).map((r) => ({
    id: r.id,
    name: r.name,
    url: r.url,
    probe: r.probe || '',
    desc: r.descr || '',
    icon: r.icon || '',
    color: r.color || 'i-web',
    group: r.grp || 'other',
    order: r.ord || 0,
  }));

  return json({ services, count: services.length });
}
