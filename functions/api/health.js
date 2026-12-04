/**
 * 站点状态探测
 * GET /api/health               → 探测所有 probe 非空的服务（后台用）
 * GET /api/health?scope=public  → 只探测 is_public=1 的（首页用，少打一半外部请求）
 *
 * 结果在 D1 的 cache 表里存 45 秒：首页每次刷新都会问一次，没必要每次真去探 12 个地址。
 * 缓存命中时直接返回上次结果，并带上 cached/age 字段，前端可显示「xx 秒前探测」。
 */
const TIMEOUT = 5000;
const CACHE_TTL_MS = 45000;

// 探测专用 URL：加一个每次都不同的 query，避免探测请求/响应落到 CF 缓存上。
// （以前用固定的 ?xcoco_health=1 配合 cf.cacheTtl=0，但 cacheTtl 最小合法值是 60，
//  写 0 属于踩坑记录里的非法用法；随机参数从根上解决，不依赖 cf 选项。）
function probeUrl(u) {
  try {
    const url = new URL(u);
    url.searchParams.set('xcoco_health', Math.random().toString(36).slice(2, 10));
    return url.toString();
  } catch (e) {
    return u;
  }
}

async function probe(url) {
  const t0 = Date.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const res = await fetch(probeUrl(url), {
      method: 'GET', redirect: 'manual',
      // 必须带 Accept：部分站点（如彩虹易支付 txprotect）对无 Accept/空 UA 的请求直接回 404
      headers: {
        'user-agent': 'xcoco-status-probe/1.0',
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
        'cache-control': 'no-cache',
      },
      // 明确要求回源（配合 probeUrl 的随机参数，双保险）
      cf: { cacheEverything: false },
      signal: ctl.signal,
    });
    return { code: res.status, ms: Date.now() - t0 };
  } catch (e) {
    const n = String((e && e.name) || e);
    return { code: 0, ms: Date.now() - t0, err: n === 'AbortError' ? 'timeout' : 'unreachable' };
  } finally { clearTimeout(timer); }
}

function reply(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store, max-age=0',
      'access-control-allow-origin': '*',
    },
  });
}

export async function onRequest(context) {
  const db = context.env.DB;
  if (!db) return reply({ checked: new Date().toISOString(), hosts: {}, error: 'D1 binding missing' }, 500);

  const url = new URL(context.request.url);
  const scope = url.searchParams.get('scope') === 'public' ? 'public' : 'all';
  const cacheKey = 'health:' + scope;

  // 1) 45 秒内的结果直接复用
  try {
    const hit = await db.prepare('SELECT v, at FROM cache WHERE k = ?').bind(cacheKey).first();
    if (hit) {
      const age = Date.now() - Date.parse(hit.at);
      if (age >= 0 && age < CACHE_TTL_MS) {
        const payload = JSON.parse(hit.v);
        return reply({ ...payload, cached: true, age });
      }
    }
  } catch (e) {
    /* 缓存表异常不影响探测 */
  }

  // 2) 真探
  const sql =
    "SELECT id, probe FROM services WHERE probe IS NOT NULL AND probe != ''" +
    (scope === 'public' ? ' AND is_public = 1' : '');
  const { results } = await db.prepare(sql).all();
  const rows = results || [];
  const targets = [...new Set(rows.map((r) => r.probe))];

  const pairs = await Promise.all(targets.map(async (u) => [u, await probe(u)]));
  const byUrl = Object.fromEntries(pairs);
  const hosts = {};
  rows.forEach((r) => { if (byUrl[r.probe]) hosts[r.id] = byUrl[r.probe]; });

  const payload = { checked: new Date().toISOString(), hosts };
  context.waitUntil(
    db.prepare('INSERT INTO cache (k, v, at) VALUES (?,?,?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, at = excluded.at')
      .bind(cacheKey, JSON.stringify(payload), new Date().toISOString())
      .run()
      .catch(() => {})
  );

  return reply({ ...payload, cached: false, age: 0 });
}
