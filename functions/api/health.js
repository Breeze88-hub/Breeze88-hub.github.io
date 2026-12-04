/**
 * 站点状态探测（Cloudflare Pages Function）
 * GET /api/health
 *
 * 探测列表从 KV 的 services 里读（只探 probe 非空的），
 * 新增服务时不用改代码。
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
  const kv = context.env.SERVICES;
  let services = [];
  if (kv) {
    try { services = (JSON.parse((await kv.get('services', { cacheTtl: 60 })) || '{"services":[]}').services) || []; } catch (e) {}
  }
  // 同一地址只探一次（多个入口可能指向同一个 host）
  const targets = [...new Set(services.map((s) => s.probe).filter(Boolean))];

  const pairs = await Promise.all(targets.map(async (u) => [u, await probe(u)]));
  const byUrl = Object.fromEntries(pairs);

  // 按服务 id 给出状态，方便前端直接对应卡片
  const hosts = {};
  services.forEach((s) => {
    if (s && s.id && s.probe && byUrl[s.probe]) hosts[s.id] = byUrl[s.probe];
  });

  return new Response(JSON.stringify({ checked: new Date().toISOString(), hosts }), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store, max-age=0',
      'access-control-allow-origin': '*',
    },
  });
}
