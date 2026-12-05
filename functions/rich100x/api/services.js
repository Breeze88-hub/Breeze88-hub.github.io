/**
 * 服务清单读写（后台用，受 Cloudflare Access 保护：xcoco.cc/rich100x）
 * 数据源：D1（绑定变量 DB，表 services）—— 强一致，改完即时生效
 *
 * GET    /rich100x/api/services           → 全部
 * POST   /rich100x/api/services           → 新增
 * PUT    /rich100x/api/services?id=xxx    → 更新
 * DELETE /rich100x/api/services?id=xxx    → 删除
 */
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

const toApi = (r) => ({
  id: r.id, name: r.name, url: r.url, probe: r.probe || '', desc: r.descr || '',
  icon: r.icon || '', color: r.color || 'i-web', group: r.grp || 'other',
  public: !!r.is_public, order: r.ord || 0,
  // 联系入口：中转标识 / 可复制账号 / 桌面备用链接 / 备注
  slug: r.slug || '', value: r.value || '', web: r.url_web || '', note: r.note || '',
});

// slug 只允许小写字母/数字/短横线，且要全局唯一（/go/<slug> 靠它定位）
function cleanSlug(v) {
  return String(v || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);
}

// 分组白名单必须来自 groups 表本身。
// 曾经这里写死过 ['business','ops','bot','other']，导致后台改「服务器」「联系」组的服务
// （甚至只是切一下「对外/自用」开关）都被静默改成「其它」——分组看起来“自己乱跑”。
async function validGroups(db) {
  const { results } = await db.prepare('SELECT id FROM groups').all();
  const set = new Set((results || []).map((r) => r.id));
  set.add('other');
  return set;
}

function clean(body, fallback = {}, allowed = null) {
  const src = { ...fallback, ...body };
  const wantGrp = String(src.group || '').trim();
  const s = {
    id: String(src.id || '').trim(),
    name: String(src.name || '').trim(),
    url: String(src.url || '').trim(),
    probe: String(src.probe || '').trim(),
    descr: String(src.desc || '').trim(),
    icon: String(src.icon || '').trim().slice(0, 4) || '·',
    color: String(src.color || 'i-web').trim(),
    grp: wantGrp && (!allowed || allowed.has(wantGrp)) ? wantGrp : 'other',
    is_public: (src.public === true || src.public === 1 || src.public === 'true') ? 1 : 0,
    ord: Number.isFinite(+src.order) ? +src.order : 100,
    slug: cleanSlug(src.slug),
    value: String(src.value || '').trim().slice(0, 120),
    url_web: String(src.web || '').trim().slice(0, 300),
    note: String(src.note || '').trim().slice(0, 120),
  };
  if (!s.id) s.id = 'svc-' + Math.random().toString(36).slice(2, 8);
  return s;
}

export async function onRequestGet(context) {
  const db = context.env.DB;
  if (!db) return json({ error: 'D1 binding missing' }, 500);
  const { results } = await db.prepare('SELECT * FROM services ORDER BY ord, name').all();
  const services = (results || []).map(toApi);
  return json({ services, count: services.length });
}

export async function onRequestPost(context) {
  const db = context.env.DB;
  if (!db) return json({ error: 'D1 binding missing' }, 500);
  let body;
  try { body = await context.request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
  const s = clean(body, {}, await validGroups(db));
  if (!s.name || !s.url) return json({ error: 'name 和 url 必填' }, 400);
  // 没显式指定 order 时排到该组末尾：以前一律给 100，导致同组新卡片实际是按名字排的
  if (!Number.isFinite(+body.order)) {
    const row = await db.prepare('SELECT MAX(ord) AS m FROM services WHERE grp = ?').bind(s.grp).first();
    s.ord = ((row && row.m) || 0) + 10;
  }
  const dup = await db.prepare('SELECT id FROM services WHERE id = ?').bind(s.id).first();
  if (dup) return json({ error: 'id 已存在' }, 409);
  if (s.slug) {
    const taken = await db.prepare('SELECT id FROM services WHERE slug = ?').bind(s.slug).first();
    if (taken) return json({ error: 'slug「' + s.slug + '」已被 ' + taken.id + ' 占用' }, 409);
  }
  await db.prepare(
    'INSERT INTO services (id,name,url,probe,descr,icon,color,grp,is_public,ord,updated_at,slug,value,url_web,note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
  ).bind(s.id, s.name, s.url, s.probe, s.descr, s.icon, s.color, s.grp, s.is_public, s.ord,
         new Date().toISOString(), s.slug, s.value, s.url_web, s.note).run();
  const row = await db.prepare('SELECT * FROM services WHERE id = ?').bind(s.id).first();
  return json({ ok: true, service: toApi(row) });
}

export async function onRequestPut(context) {
  const db = context.env.DB;
  if (!db) return json({ error: 'D1 binding missing' }, 500);
  const id = new URL(context.request.url).searchParams.get('id');
  if (!id) return json({ error: '缺少 id' }, 400);
  const cur = await db.prepare('SELECT * FROM services WHERE id = ?').bind(id).first();
  if (!cur) return json({ error: 'not found' }, 404);
  let body;
  try { body = await context.request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
  const s = clean(body, toApi(cur), await validGroups(db));
  s.id = id;
  if (s.slug) {
    const taken = await db.prepare('SELECT id FROM services WHERE slug = ? AND id != ?').bind(s.slug, id).first();
    if (taken) return json({ error: 'slug「' + s.slug + '」已被 ' + taken.id + ' 占用' }, 409);
  }
  await db.prepare(
    'UPDATE services SET name=?,url=?,probe=?,descr=?,icon=?,color=?,grp=?,is_public=?,ord=?,updated_at=?,slug=?,value=?,url_web=?,note=? WHERE id=?'
  ).bind(s.name, s.url, s.probe, s.descr, s.icon, s.color, s.grp, s.is_public, s.ord,
         new Date().toISOString(), s.slug, s.value, s.url_web, s.note, id).run();
  const row = await db.prepare('SELECT * FROM services WHERE id = ?').bind(id).first();
  return json({ ok: true, service: toApi(row) });
}

export async function onRequestDelete(context) {
  const db = context.env.DB;
  if (!db) return json({ error: 'D1 binding missing' }, 500);
  const id = new URL(context.request.url).searchParams.get('id');
  if (!id) return json({ error: '缺少 id' }, 400);
  const cur = await db.prepare('SELECT id FROM services WHERE id = ?').bind(id).first();
  if (!cur) return json({ error: 'not found' }, 404);
  await db.prepare('DELETE FROM services WHERE id = ?').bind(id).run();
  const { results } = await db.prepare('SELECT count(*) AS n FROM services').all();
  return json({ ok: true, count: (results || [{}])[0].n || 0 });
}
