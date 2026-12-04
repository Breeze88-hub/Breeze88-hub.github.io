/**
 * 站点状态探测
 * GET /api/health → 逐个探测 services 表里 probe 非空的地址
 * 探测列表来自 D1，新增服务自动纳入。
 */
const TIMEOUT = 5000;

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

export async function onRequest(context) {
  const db = context.env.DB;
  const hosts = {};
  if (!db) {
    return new Response(JSON.stringify({ checked: new Date().toISOString(), hosts, error: 'D1 binding missing' }), {
      status: 500, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    });
  }

  const { results } = await db.prepare("SELECT id, probe FROM services WHERE probe IS NOT NULL AND probe != ''").all();
  const rows = results || [];
  const targets = [...new Set(rows.map((r) => r.probe))];

  const pairs = await Promise.all(targets.map(async (u) => [u, await probe(u)]));
  const byUrl = Object.fromEntries(pairs);
  rows.forEach((r) => { if (byUrl[r.probe]) hosts[r.id] = byUrl[r.probe]; });

  return new Response(JSON.stringify({ checked: new Date().toISOString(), hosts }), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store, max-age=0',
      'access-control-allow-origin': '*',
    },
  });
}
