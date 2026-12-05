/**
 * 排序接口（后台用，受 Cloudflare Access 保护：xcoco.cc/rich100x）
 *
 * POST /rich100x/api/order
 *   { "kind": "services", "group": "contact", "ids": ["kf", "qq-group"] }
 *   { "kind": "groups",   "ids": ["business", "server", "contact", "robot", "other"] }
 *
 * 语义是「按数组顺序重排整组」，不是「交换两个 ord」：
 *   - 交换两个 ord 在 ord 相同时等于没换（历史数据大量是 100），而且并发下容易互相覆盖
 *   - 整组重排幂等，重复提交同一数组结果一致
 *
 * 落库用 db.batch()：一次要么全成功要么全不动，不会出现「换了一半」。
 * ord 步长 10，留出手动插入的余地。
 */
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

const STEP = 10;

export async function onRequestPost(context) {
  const db = context.env.DB;
  if (!db) return json({ error: 'D1 binding missing' }, 500);

  let body;
  try { body = await context.request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }

  const kind = String((body && body.kind) || '').trim();
  const ids = Array.isArray(body && body.ids) ? body.ids.map((x) => String(x)) : [];

  if (!ids.length) return json({ error: 'ids 不能为空' }, 400);
  if (new Set(ids).size !== ids.length) return json({ error: 'ids 有重复项' }, 400);

  if (kind === 'services') {
    const group = String((body && body.group) || '').trim();
    if (!group) return json({ error: '缺少 group' }, 400);

    // 必须正好是该组的全部服务：漏传会让没出现在数组里的卡片 ord 保持旧值，顺序就乱了
    const { results } = await db.prepare('SELECT id FROM services WHERE grp = ?').bind(group).all();
    const have = new Set((results || []).map((r) => r.id));
    if (have.size !== ids.length) {
      return json({ error: 'ids 数量与该分组服务数不一致（该组 ' + have.size + ' 个，收到 ' + ids.length + ' 个）' }, 400);
    }
    for (const id of ids) {
      if (!have.has(id)) return json({ error: '服务 ' + id + ' 不在分组 ' + group + ' 里' }, 400);
    }

    const now = new Date().toISOString();
    const stmts = ids.map((id, i) =>
      db.prepare('UPDATE services SET ord = ?, updated_at = ? WHERE id = ? AND grp = ?')
        .bind((i + 1) * STEP, now, id, group)
    );
    await db.batch(stmts);
    return json({ ok: true, kind, group, updated: ids.length });
  }

  if (kind === 'groups') {
    const { results } = await db.prepare('SELECT id FROM groups').all();
    const have = new Set((results || []).map((r) => r.id));
    if (have.size !== ids.length) {
      return json({ error: 'ids 数量与分组总数不一致（共 ' + have.size + ' 个，收到 ' + ids.length + ' 个）' }, 400);
    }
    for (const id of ids) {
      if (!have.has(id)) return json({ error: '分组 ' + id + ' 不存在' }, 400);
    }

    const now = new Date().toISOString();
    const stmts = ids.map((id, i) =>
      db.prepare('UPDATE groups SET ord = ?, updated_at = ? WHERE id = ?').bind((i + 1) * STEP, now, id)
    );
    await db.batch(stmts);
    return json({ ok: true, kind, updated: ids.length });
  }

  return json({ error: 'kind 只能是 services 或 groups' }, 400);
}

export async function onRequestGet() {
  return json({ error: '用 POST' }, 405);
}
