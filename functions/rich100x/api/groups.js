/**
 * 分组管理（受 Cloudflare Access 保护：xcoco.cc/rich100x）
 * GET    /rich100x/api/groups           → 全部分组（含每组服务数）
 * POST   /rich100x/api/groups           → 新增
 * PUT    /rich100x/api/groups?id=xxx    → 改名 / 改排序
 * DELETE /rich100x/api/groups?id=xxx&to=yyy → 删除，组内服务转到 to（默认 other）
 */
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

export async function onRequestGet(context) {
  const db = context.env.DB;
  if (!db) return json({ error: 'D1 binding missing' }, 500);
  const { results } = await db.prepare(
    'SELECT g.id, g.name, g.ord, g.icon, (SELECT count(*) FROM services s WHERE s.grp = g.id) AS n FROM groups g ORDER BY g.ord, g.name'
  ).all();
  const groups = (results || []).map((g) => ({ id: g.id, name: g.name, order: g.ord || 0, icon: g.icon || '', count: g.n || 0 }));
  return json({ groups, count: groups.length });
}

export async function onRequestPost(context) {
  const db = context.env.DB;
  if (!db) return json({ error: 'D1 binding missing' }, 500);
  let body;
  try { body = await context.request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
  const name = String(body.name || '').trim();
  if (!name) return json({ error: '分组名必填' }, 400);
  let id = String(body.id || '').trim().replace(/[^a-z0-9_-]/gi, '');
  if (!id) id = 'g-' + Math.random().toString(36).slice(2, 7);
  const dup = await db.prepare('SELECT id FROM groups WHERE id = ?').bind(id).first();
  if (dup) return json({ error: '分组 id 已存在' }, 409);
  const ord = Number.isFinite(+body.order) ? +body.order : 100;
  await db.prepare('INSERT INTO groups (id,name,ord,icon,updated_at) VALUES (?,?,?,?,?)')
    .bind(id, name, ord, String(body.icon || ''), new Date().toISOString()).run();
  const row = await db.prepare('SELECT id,name,ord,icon FROM groups WHERE id = ?').bind(id).first();
  return json({ ok: true, group: { id: row.id, name: row.name, order: row.ord, icon: row.icon || '', count: 0 } });
}

export async function onRequestPut(context) {
  const db = context.env.DB;
  if (!db) return json({ error: 'D1 binding missing' }, 500);
  const id = new URL(context.request.url).searchParams.get('id');
  if (!id) return json({ error: '缺少 id' }, 400);
  const cur = await db.prepare('SELECT * FROM groups WHERE id = ?').bind(id).first();
  if (!cur) return json({ error: 'not found' }, 404);
  let body;
  try { body = await context.request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
  const name = body.name !== undefined ? String(body.name).trim() || cur.name : cur.name;
  const ord = Number.isFinite(+body.order) ? +body.order : cur.ord;
  const icon = body.icon !== undefined ? String(body.icon) : (cur.icon || '');
  await db.prepare('UPDATE groups SET name=?, ord=?, icon=?, updated_at=? WHERE id=?')
    .bind(name, ord, icon, new Date().toISOString(), id).run();
  const row = await db.prepare(
    'SELECT g.id,g.name,g.ord,g.icon,(SELECT count(*) FROM services s WHERE s.grp=g.id) AS n FROM groups g WHERE g.id=?'
  ).bind(id).first();
  return json({ ok: true, group: { id: row.id, name: row.name, order: row.ord, icon: row.icon || '', count: row.n || 0 } });
}

export async function onRequestDelete(context) {
  const db = context.env.DB;
  if (!db) return json({ error: 'D1 binding missing' }, 500);
  const u = new URL(context.request.url);
  const id = u.searchParams.get('id');
  const to = u.searchParams.get('to') || 'other';
  if (!id) return json({ error: '缺少 id' }, 400);
  if (id === 'other') return json({ error: '「其它」是兜底分组，不能删' }, 400);
  const cur = await db.prepare('SELECT id FROM groups WHERE id = ?').bind(id).first();
  if (!cur) return json({ error: 'not found' }, 404);
  // 组内服务先转到兜底分组
  await db.prepare('UPDATE services SET grp = ? WHERE grp = ?').bind(to, id).run();
  await db.prepare('DELETE FROM groups WHERE id = ?').bind(id).run();
  const { results } = await db.prepare('SELECT count(*) AS n FROM groups').all();
  return json({ ok: true, moved_to: to, count: (results || [{}])[0].n || 0 });
}
