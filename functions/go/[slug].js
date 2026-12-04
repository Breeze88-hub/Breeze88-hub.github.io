/**
 * 联系入口中转：GET /go/<slug>
 *
 * 前端卡片只放 href="/go/<slug>"，号码和深链都不出现在 HTML 里。
 * 按 D1 里那条记录的两条链接自动决定响应（url = 主链接，url_web = 桌面备用）：
 *   url 是 http(s)://  → 302 直接跳（kind=jump）
 *   url 是自定义 scheme → 手机：唤起页（JS 唤起 + 按钮 + 账号复制）；桌面：有 url_web 就 302 过去，否则给复制页
 *   url 为空           → 有 url_web 就 302，否则 200 只有账号可复制的兜底页
 *
 * 为什么要有 url_web：自定义 scheme 在桌面端点了没反应。Q 群这种「手机能唤起群名片、
 * 桌面有官方网页」的入口，两条链接各管一头，比全平台 302 到网页或全平台唤起都更稳。
 *
 * 只放行 is_public=1 的记录：自用渠道不会被 /go 探测到。
 * 每次访问异步写一条 clicks（waitUntil，不拖慢响应）。
 *
 * 2026-12-04：按需求去掉二维码。落地页只保留「唤起 / 复制账号」两条路径，
 * 不再引用任何图片，页面体积从 ~12KB 图片降到纯文本。
 */

const UA = {
  wx: /MicroMessenger/i,
  tg: /Telegram/i,
  qq: /QQ\/|mqqbrowser|QQBrowser|MobileQQ/i,
  mobile: /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i,
};

// 进程内缓存：同一个 Worker 实例在 60 秒内重复处理同一 slug 时不再查 D1。
// /go 的流量特征是「同一个 slug 被反复点」，这层缓存能省掉绝大部分 D1 往返。
const ROW_TTL = 60000;
const rowCache = new Map();

function cacheGet(slug) {
  const hit = rowCache.get(slug);
  if (!hit) return null;
  if (Date.now() - hit.at > ROW_TTL) {
    rowCache.delete(slug);
    return null;
  }
  return hit.row;
}

function cacheSet(slug, row) {
  if (rowCache.size > 200) rowCache.clear();
  rowCache.set(slug, { row, at: Date.now() });
}

function uaFamily(ua) {
  if (!ua) return 'other';
  if (UA.wx.test(ua)) return 'wx';
  if (UA.tg.test(ua)) return 'tg';
  if (UA.qq.test(ua)) return 'qq';
  if (UA.mobile.test(ua)) return 'mobile';
  return 'desktop';
}

function refHost(ref) {
  if (!ref) return '';
  try {
    return new URL(ref).hostname.slice(0, 80);
  } catch (e) {
    return '';
  }
}

const esc = (s) =>
  String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 落地页自带样式：不依赖 /css/nav.css，避免被边缘缓存挡住或主题改版影响
function page({ title, icon, name, note, value, autoUrl, hint, slug, back = '/' }) {
  const hasValue = !!value;
  const schemeScript = autoUrl
    ? `<script>(function(){var t=${JSON.stringify(autoUrl)};setTimeout(function(){try{location.href=t}catch(e){}},60)})()</script>`
    : '';
  return `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#5b7cff">
<link rel="icon" href="/img/favicon-32.png">
<style>
  :root{--bg:#0f1117;--panel:#161922;--line:rgba(255,255,255,.09);--text:#e8eaf0;--muted:#98a0b3;--brand:#5b7cff}
  @media (prefers-color-scheme:light){:root{--bg:#f5f6fa;--panel:#fff;--line:rgba(15,20,40,.1);--text:#161a24;--muted:#6b7280}}
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
    background:var(--bg);color:var(--text);padding:26px 18px;
    font:15px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}
  .box{width:100%;max-width:340px;background:var(--panel);border:1px solid var(--line);
    border-radius:18px;padding:28px 22px;text-align:center}
  .ico{width:54px;height:54px;border-radius:15px;margin:0 auto 14px;display:flex;
    align-items:center;justify-content:center;font-size:24px;font-weight:700;color:#fff;
    background:linear-gradient(135deg,#5b7cff,#8b5cf6)}
  h1{margin:0 0 6px;font-size:19px}
  .note{margin:0 0 18px;color:var(--muted);font-size:13.5px}
  .val{display:flex;gap:8px;align-items:center;justify-content:center;margin:0 0 16px;flex-wrap:wrap}
  .val code{background:rgba(128,128,128,.14);border:1px solid var(--line);border-radius:9px;
    padding:9px 13px;font-size:15px;letter-spacing:.02em;word-break:break-all}
  button,a.btn{display:inline-block;padding:10px 18px;border-radius:10px;font-size:14px;
    border:1px solid var(--line);background:transparent;color:var(--text);cursor:pointer;
    text-decoration:none;transition:border-color .15s,color .15s}
  button:hover,a.btn:hover{border-color:var(--brand);color:var(--brand)}
  .primary{background:var(--brand);border-color:var(--brand);color:#fff}
  .primary:hover{color:#fff;filter:brightness(1.08)}
  .hint{margin:16px 0 0;font-size:12.5px;color:var(--muted)}
  .back{display:block;margin-top:18px;font-size:13px;color:var(--muted);text-decoration:none}
  .back:hover{color:var(--brand)}
</style></head>
<body><div class="box">
  <div class="ico">${esc(icon || '·')}</div>
  <h1>${esc(name)}</h1>
  ${note ? `<p class="note">${esc(note)}</p>` : ''}
  ${hasValue ? `<div class="val"><code id="v">${esc(value)}</code><button id="cp">复制</button></div>` : ''}
  ${autoUrl ? `<p><a class="btn primary" href="${esc(autoUrl)}">打开 App</a></p>` : ''}
  ${!hasValue && !autoUrl ? '<p class="note">这个入口还没配置好</p>' : ''}
  ${hint ? `<p class="hint">${esc(hint)}</p>` : ''}
  <a class="back" href="${esc(back)}">← 返回 xcoco</a>
</div>
<script>
(function(){
  var b=document.getElementById('cp'), v=document.getElementById('v');
  if(!b||!v) return;
  var SLUG=${JSON.stringify(slug || '')};
  // 复制成功上报一次，/stats/ 的「复制」列才有数
  function report(){
    if(!SLUG) return;
    try{
      fetch('/api/click',{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({slug:SLUG,kind:'copy'}),keepalive:true}).catch(function(){});
    }catch(e){}
  }
  function ok(){ b.textContent='已复制'; report(); setTimeout(function(){ b.textContent='复制'; },1600); }
  function fallback(){ var t=document.createElement('textarea'); t.value=v.textContent;
    t.style.position='fixed'; t.style.opacity='0'; document.body.appendChild(t); t.select();
    try{document.execCommand('copy');ok();}catch(e){}
    document.body.removeChild(t); }
  b.addEventListener('click',function(){
    if(navigator.clipboard&&navigator.clipboard.writeText){
      navigator.clipboard.writeText(v.textContent).then(ok).catch(fallback);
    } else fallback();
  });
})();
</script>
${schemeScript}
</body></html>`;
}

async function track(ctx, slug, kind, request) {
  try {
    const db = ctx.env.DB;
    if (!db) return;
    const ua = request.headers.get('user-agent') || '';
    await db
      .prepare('INSERT INTO clicks (slug, ts, kind, ua, ref, country) VALUES (?,?,?,?,?,?)')
      .bind(
        slug,
        new Date().toISOString(),
        kind,
        uaFamily(ua),
        refHost(request.headers.get('referer') || ''),
        (request.cf && request.cf.country) || ''
      )
      .run();
  } catch (e) {
    /* 埋点失败绝不影响跳转 */
  }
}

function html(body, status = 200) {
  return new Response(body, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store, max-age=0',
      'x-robots-tag': 'noindex, nofollow',
    },
  });
}

export async function onRequest(context) {
  const { request, env, params } = context;
  const slug = String((params && params.slug) || '').trim();
  const db = env.DB;

  if (!db) return html(page({ title: '暂不可用', name: '暂不可用', note: '数据未连接' }), 500);
  if (!slug) return html(page({ title: '没找到', name: '没找到', note: '缺少入口标识' }), 404);

  let row = cacheGet(slug);
  if (!row) {
    row = await db
      .prepare('SELECT id, name, url, url_web, value, note, icon FROM services WHERE slug = ? AND is_public = 1')
      .bind(slug)
      .first();
    if (row) cacheSet(slug, row);
  }

  if (!row) {
    return html(page({ title: '入口不存在', name: '这个入口不存在', note: '链接可能已经过期，或者还没开放' }), 404);
  }

  const url = String(row.url || '').trim();
  const urlWeb = String(row.url_web || '').trim();
  const fam = uaFamily(request.headers.get('user-agent') || '');
  const onPhone = fam === 'mobile' || fam === 'qq' || fam === 'wx' || fam === 'tg';
  const base = { title: row.name, icon: row.icon, name: row.name, note: row.note, value: row.value, slug };

  const jump = (target) => {
    context.waitUntil(track(context, slug, 'jump', request));
    return new Response(null, {
      status: 302,
      headers: { location: target, 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
    });
  };

  // 1) 普通网页地址：全平台直接 302，用户无感
  if (/^https?:\/\//i.test(url)) return jump(url);

  // 2) 自定义 scheme：手机走唤起页；桌面有 url_web 就跳过去，否则只给账号
  if (url) {
    if (!onPhone && urlWeb) return jump(urlWeb);
    context.waitUntil(track(context, slug, 'view', request));
    return html(page({
      ...base,
      // 桌面端不自动触发：只会弹「打开外部程序」的无效提示，交给按钮由用户决定
      autoUrl: onPhone ? url : '',
      hint: onPhone
        ? (row.value ? '没反应就点上面的按钮，或复制账号到 App 里搜索' : '没反应就点上面的按钮')
        : (row.value ? '复制账号到手机 App 里搜索添加' : ''),
    }));
  }

  // 3) 没配主链接：有网页版就跳，否则只给可复制的账号
  if (urlWeb) return jump(urlWeb);
  context.waitUntil(track(context, slug, 'view', request));
  return html(page({
    ...base,
    hint: row.value ? '复制账号，到 App 里搜索添加' : '',
  }));
}
