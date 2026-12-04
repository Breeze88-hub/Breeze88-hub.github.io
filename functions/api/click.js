/**
 * 复制埋点：POST /api/click  { slug, kind }
 *
 * 只有前端「复制号码」这种动作拿不到 /go 的机会，需要单独上报。
 * 限流做得很轻：同 slug + 同 UA 家族 10 秒内只记一次，够用且不需要额外状态。
 */
const WINDOW_MS = 10000;
const recent = new Map(); // 进程内去重；多实例时只是少记几条，不影响趋势

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

function uaFamily(ua) {
  if (!ua) return 'other';
  if (/MicroMessenger/i.test(ua)) return 'wx';
  if (/Telegram/i.test(ua)) return 'tg';
  if (/QQ\/|mqqbrowser|QQBrowser|MobileQQ/i.test(ua)) return 'qq';
  if (/Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(ua)) return 'mobile';
  return 'desktop';
}

export async function onRequestPost(context) {
  const db = context.env.DB;
  if (!db) return json({ ok: false, error: 'D1 binding missing' }, 500);

  let body;
  try {
    body = await context.request.json();
  } catch (e) {
    return json({ ok: false, error: 'bad json' }, 400);
  }

  const slug = String((body && body.slug) || '').trim().slice(0, 64);
  const kind = String((body && body.kind) || 'copy').trim().slice(0, 16);
  if (!slug) return json({ ok: false, error: 'slug required' }, 400);
  if (!['copy', 'view', 'jump'].includes(kind)) return json({ ok: false, error: 'bad kind' }, 400);

  const ua = context.request.headers.get('user-agent') || '';
  const fam = uaFamily(ua);
  const key = slug + '|' + fam + '|' + kind;
  const now = Date.now();
  const last = recent.get(key) || 0;
  if (now - last < WINDOW_MS) return json({ ok: true, deduped: true });
  recent.set(key, now);
  if (recent.size > 500) recent.clear();

  // 只记公开存在的 slug，避免被塞垃圾数据
  const row = await db.prepare('SELECT id FROM services WHERE slug = ? AND is_public = 1').bind(slug).first();
  if (!row) return json({ ok: false, error: 'unknown slug' }, 404);

  try {
    let ref = '';
    try {
      ref = new URL(context.request.headers.get('referer') || '').hostname.slice(0, 80);
    } catch (e) {}
    await db
      .prepare('INSERT INTO clicks (slug, ts, kind, ua, ref, country) VALUES (?,?,?,?,?,?)')
      .bind(slug, new Date().toISOString(), kind, fam, ref, (context.request.cf && context.request.cf.country) || '')
      .run();
  } catch (e) {
    return json({ ok: false, error: 'write failed' }, 500);
  }
  return json({ ok: true });
}

export async function onRequestGet() {
  return json({ ok: false, error: 'use POST' }, 405);
}
