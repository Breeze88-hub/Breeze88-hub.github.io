/**
 * 公开服务列表 + 分组（前台用）
 * GET /api/services → 只返回 is_public = 1 的服务，附带分组定义
 * 数据源：D1（绑定变量 DB，表 services / groups）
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

  const [svcRes, grpRes] = await Promise.all([
    db.prepare('SELECT id,name,url,probe,descr,icon,color,grp,ord FROM services WHERE is_public = 1 ORDER BY ord, name').all(),
    db.prepare('SELECT id,name,ord,icon FROM groups ORDER BY ord, name').all(),
  ]);

  const services = (svcRes.results || []).map((r) => ({
    id: r.id, name: r.name, url: r.url, probe: r.probe || '', desc: r.descr || '',
    icon: r.icon || '', color: r.color || 'i-web', group: r.grp || 'other', order: r.ord || 0,
  }));

  const groups = (grpRes.results || []).map((g) => ({
    id: g.id, name: g.name, order: g.ord || 0, icon: g.icon || '',
  }));

  // 只保留有公开服务的分组，顺序按 groups.ord
  const used = new Set(services.map((s) => s.group));
  const visibleGroups = groups.filter((g) => used.has(g.id));
  // 兜底：服务引用了已删除的分组时，挂到「其它」
  services.forEach((s) => {
    if (!groups.some((g) => g.id === s.group)) {
      s.group = 'other';
      if (!visibleGroups.some((g) => g.id === 'other')) visibleGroups.push({ id: 'other', name: '其它', order: 900, icon: '' });
    }
  });

  return json({ services, groups: visibleGroups, count: services.length });
}
