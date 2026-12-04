/**
 * 联系入口中转：GET /go/<slug>
 *
 * 前端卡片只放 href="/go/<slug>"，号码和深链都不出现在 HTML 里。
 * 这里按 D1 里那条记录的 url 形态自动决定响应：
 *   url 是 http(s)://  → 302 直接跳（kind=jump）
 *   url 是自定义 scheme → 200 中转页，JS 唤起 App，2 秒没反应就露出二维码/号码（kind=view）
 *   url 为空、只有 qr   → 200 扫码页（kind=view）
 *   都没有             → 404 落地页
 *
 * 只放行 is_public=1 的记录：自用渠道不会被 /go 探测到。
 * 每次访问异步写一条 clicks（waitUntil，不拖慢响应）。
 */

const UA = {
  wx: /MicroMessenger/i,
  tg: /Telegram/i,
  qq: /QQ\/|mqqbrowser|QQBrowser|MobileQQ/i,
  mobile: /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i,
};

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
function page({ title, icon, color, name, note, value, qr, autoUrl, hint, back = '/' }) {
  hint = hint || '';
  const hasQr = !!qr;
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
  .box{width:100%;max-width:360px;background:var(--panel);border:1px solid var(--line);
    border-radius:18px;padding:26px 22px;text-align:center}
  .ico{width:54px;height:54px;border-radius:15px;margin:0 auto 14px;display:flex;
    align-items:center;justify-content:center;font-size:24px;font-weight:700;color:#fff;
    background:linear-gradient(135deg,#5b7cff,#8b5cf6)}
  h1{margin:0 0 6px;font-size:19px}
  .note{margin:0 0 18px;color:var(--muted);font-size:13.5px}
  .qr{width:100%;max-width:236px;aspect-ratio:1;margin:0 auto 16px;border-radius:14px;
    background:#fff;padding:8px;display:block}
  .val{display:flex;gap:8px;align-items:center;justify-content:center;margin:0 0 16px}
  .val code{background:rgba(128,128,128,.14);border:1px solid var(--line);border-radius:9px;
    padding:8px 12px;font-size:14px;word-break:break-all}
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
  ${hasQr ? `<img class="qr" src="${esc(qr)}" alt="${esc(name)} 二维码" onerror="this.style.display='none'">` : ''}
  ${hasValue ? `<div class="val"><code id="v">${esc(value)}</code><button id="cp">复制</button></div>` : ''}
  ${autoUrl ? `<p><a class="btn primary" href="${esc(autoUrl)}">没自动跳转？点这里</a></p>` : ''}
  ${hasQr || hasValue ? '' : '<p class="note">这个入口还没配置好</p>'}
  ${hint ? `<p class="hint">${esc(hint)}</p>` : ''}
  <a class="back" href="${esc(back)}">← 返回 xcoco</a>
</div>
<script>
(function(){
  var b=document.getElementById('cp'), v=document.getElementById('v');
  if(!b||!v) return;
  function ok(){ b.textContent='已复制'; setTimeout(function(){ b.textContent='复制'; },1600); }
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

  const row = await db
    .prepare('SELECT id, name, url, qr, value, note, icon FROM services WHERE slug = ? AND is_public = 1')
    .bind(slug)
    .first();

  if (!row) {
    return html(page({ title: '入口不存在', name: '这个入口不存在', note: '链接可能已经过期，或者还没开放' }), 404);
  }

  const url = String(row.url || '').trim();
  const isHttp = /^https?:\/\//i.test(url);
  const fam = uaFamily(request.headers.get('user-agent') || '');
  const inApp = fam === 'qq' || fam === 'wx' || fam === 'tg';
  const onPhone = inApp || fam === 'mobile';
  // 二维码只对「在电脑上、拿手机扫」这个场景有意义；
  // 手机自己看自己的码没用，App 内浏览器里更是刚扫完又看到同一张码。
  const showQr = !!row.qr && !onPhone;
  const base = {
    title: row.name, icon: row.icon, name: row.name, note: row.note, value: row.value,
    qr: showQr ? row.qr : '',
  };

  // 1) 普通网页地址：直接 302，用户无感
  if (isHttp) {
    context.waitUntil(track(context, slug, 'jump', request));
    return new Response(null, {
      status: 302,
      headers: { location: url, 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
    });
  }

  // 2) 自定义 scheme：不能 302（浏览器行为不一致且无法兜底），走中转页
  if (url) {
    context.waitUntil(track(context, slug, 'view', request));
    return html(page({
      ...base,
      // 桌面端不自动触发：只会弹「打开外部程序」的无效提示，交给按钮由用户决定
      autoUrl: onPhone ? url : '',
      hint: onPhone
        ? (row.value ? '没反应就点上面的按钮，或复制号码到 App 里搜索添加' : '没反应就点上面的按钮')
        : (showQr
            ? '用手机扫码打开；在手机上会直接唤起 App'
            : (row.value ? '复制号码到手机 App 里搜索添加' : '')),
    }));
  }

  // 3) 只有二维码 / 号码：扫码页
  context.waitUntil(track(context, slug, 'view', request));
  return html(page({
    ...base,
    hint: row.value && onPhone ? '复制号码，到 App 里搜索添加' : '',
  }));
}
