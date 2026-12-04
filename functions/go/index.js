/**
 * GET /go/ → 入口索引页
 *
 * 不是给用户看的导航，是给「我」看的：一条条列出当前可用的 slug 和目标，
 * 排查「某个入口跳不动」时不用去翻 D1。带 noindex。
 */
const esc = (s) =>
  String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function onRequest(context) {
  const db = context.env.DB;
  const rows = db
    ? (await db
        .prepare("SELECT slug, name, url, qr, value, note FROM services WHERE slug != '' AND is_public = 1 ORDER BY grp, ord")
        .all()).results || []
    : [];

  const list = rows
    .map((r) => {
      const kind = /^https?:\/\//i.test(r.url || '')
        ? '302 跳转'
        : r.url
          ? '唤起 App'
          : r.qr
            ? '扫码页'
            : '未配置';
      return `<tr><td><a href="/go/${esc(r.slug)}">${esc(r.slug)}</a></td>
        <td>${esc(r.name)}</td><td>${esc(kind)}</td>
        <td class="u">${esc(r.url || '—')}</td></tr>`;
    })
    .join('');

  const body = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>入口索引 · xcoco</title><meta name="robots" content="noindex,nofollow">
<style>
 body{margin:0;padding:26px 18px;background:#0f1117;color:#e8eaf0;
   font:14px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif}
 @media (prefers-color-scheme:light){body{background:#f5f6fa;color:#161a24}}
 h1{font-size:17px;margin:0 0 16px}
 table{border-collapse:collapse;width:100%;max-width:900px}
 th,td{text-align:left;padding:8px 10px;border-bottom:1px solid rgba(128,128,128,.22);vertical-align:top}
 th{font-size:12.5px;color:#98a0b3;font-weight:600}
 td.u{color:#98a0b3;font-size:12.5px;word-break:break-all}
 a{color:#5b7cff;text-decoration:none}
</style></head><body>
<h1>入口索引（共 ${rows.length} 条，仅 is_public=1）</h1>
<table><thead><tr><th>slug</th><th>名称</th><th>行为</th><th>目标</th></tr></thead>
<tbody>${list || '<tr><td colspan="4">还没有配置入口</td></tr>'}</tbody></table>
</body></html>`;

  return new Response(body, {
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' },
  });
}
