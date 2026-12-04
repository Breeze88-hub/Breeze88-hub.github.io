/**
 * 站点状态探测
 * GET /api/health → 逐个探测 services 表里 probe 非空的地址
 * 探测列表来自 D1，新增服务自动纳入。
 */
const TIMEOUT = 5000;

async function probe(url) {
  const t0 = Date.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const res = await fetch(url, {
      method: 'GET', redirect: 'manual',
      headers: { 'user-agent': 'xcoco-status-probe/1.0' },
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
