/**
 * 站点状态探测（Cloudflare Pages Function）
 * 路由：/api/health
 *
 * 浏览器里 JS 跨域探测别的站会被 CORS 拦，这个函数跑在 Cloudflare 边缘，
 * 由服务端逐个请求各子域，把状态码和耗时返回给页面，前端据此染色。
 *
 * 返回：{ "km": {"code":200,"ms":120}, "ai": {"code":526,"ms":80}, ... }
 *   code = 0 表示连不上/超时；302 算可达（跳登录）；401/403 记为需认证
 */

const TARGETS = [
  ['km', 'https://km.xcoco.cc/'],
  ['zf', 'https://zf.xcoco.cc/'],
  ['1p', 'https://1p.xcoco.cc/'],
  ['ai', 'https://ai.xcoco.cc/'],
  ['aut', 'https://aut.xcoco.cc/'],
  ['pm', 'https://pm.xcoco.cc/'],
  ['a2a', 'https://a2a.xcoco.cc/'],
  ['api', 'https://api.xcoco.cc/'],
];

const TIMEOUT = 5000;

async function probe(url) {
  const t0 = Date.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'manual',          // 别跟到登录页，302 本身就是“活着”的证据
      headers: { 'user-agent': 'xcoco-status-probe/1.0' },
      signal: ctl.signal,
    });
    return { code: res.status, ms: Date.now() - t0 };
  } catch (e) {
    const msg = String((e && e.name) || e);
    return { code: 0, ms: Date.now() - t0, err: msg === 'AbortError' ? 'timeout' : 'unreachable' };
  } finally {
    clearTimeout(timer);
  }
}

export async function onRequest(context) {
  const results = await Promise.all(TARGETS.map(async ([key, url]) => [key, await probe(url)]));
  const payload = Object.fromEntries(results);
  return new Response(JSON.stringify({ checked: new Date().toISOString(), hosts: payload }), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      // 边缘缓存 2 分钟：够新鲜，也不会每次刷页面都去打一遍所有子域
      'cache-control': 'public, max-age=120',
      'access-control-allow-origin': '*',
    },
  });
}
