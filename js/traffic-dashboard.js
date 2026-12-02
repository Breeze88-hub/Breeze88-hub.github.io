/* 流量看板 —— 纯前端，读 /data/traffic.json 后手绘 SVG，不引任何图表库。
   数据由 .github/workflows/traffic.yml 每日拉 Cloudflare Web Analytics(RUM) 累积。
   指标口径：count = 页面浏览量(PV)；sum.visits = 访问次数/会话数（不是严格意义的独立访客）。 */
(function () {
  var root = document.getElementById('traffic-dash');
  if (!root) return;

  var STYLE = ''
    + '#traffic-dash{font-size:14px;line-height:1.6}'
    + '.td-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:18px 0 26px}'
    + '.td-card{background:rgba(255,255,255,.05);border-radius:12px;padding:16px 18px}'
    + '.td-card .k{font-size:12px;opacity:.62;letter-spacing:.02em}'
    + '.td-card .v{font-size:26px;font-weight:700;margin-top:6px;font-variant-numeric:tabular-nums;white-space:nowrap}'
    + '.td-card .u{font-size:12px;opacity:.55;margin-left:4px;font-weight:400}'
    + '#article-container .td-t a,#page .td-t a{text-decoration:none!important;border-bottom:none!important;background-image:none!important}'
    + '#article-container .td-t a::after,#page .td-t a::after{display:none!important}'
    + '.td-chart svg{max-width:100%;height:auto;display:block}'
    + '.td-h{font-size:16px;font-weight:600;margin:26px 0 10px;display:flex;align-items:baseline;gap:10px}'
    + '.td-h small{font-size:12px;font-weight:400;opacity:.55}'
    + '.td-chart{background:rgba(255,255,255,.04);border-radius:12px;padding:14px 10px 6px}'
    + '.td-legend{display:flex;gap:18px;font-size:12px;opacity:.8;padding:0 8px 6px}'
    + '.td-legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px}'
    + 'table.td-t{width:100%;border-collapse:collapse;font-size:13px}'
    + 'table.td-t th,table.td-t td{text-align:left;padding:8px 10px;border-bottom:1px solid rgba(255,255,255,.07)}'
    + 'table.td-t th{font-weight:500;opacity:.6;font-size:12px}'
    + 'table.td-t td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}'
    + '.td-2col{display:grid;grid-template-columns:1fr 1fr;gap:26px}'
    + '@media(max-width:720px){.td-2col{grid-template-columns:1fr}}'
    + '.td-note{margin-top:26px;font-size:12px;opacity:.6;border-left:2px solid rgba(255,255,255,.15);padding-left:12px}'
    + '.td-empty{padding:22px 0;text-align:center;opacity:.55}';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(n) { return (n || 0).toLocaleString('en-US'); }

  function lineChart(days, series, w, h) {
    var padL = 44, padR = 12, padT = 14, padB = 26;
    var iw = w - padL - padR, ih = h - padT - padB;
    var max = 1;
    series.forEach(function (s) { s.data.forEach(function (v) { if (v > max) max = v; }); });
    var step = Math.pow(10, Math.floor(Math.log(max) / Math.LN10));
    if (max / step < 4) step = step / 2;
    var top = Math.max(1, Math.ceil(max / step) * step);
    var x = function (i) { return padL + (days.length <= 1 ? iw / 2 : i * iw / (days.length - 1)); };
    var y = function (v) { return padT + ih - (v / top) * ih; };

    var out = ['<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="' + h + '" preserveAspectRatio="none" role="img">'];
    for (var g = 0; g <= 4; g++) {
      var val = top * g / 4, yy = y(val);
      out.push('<line x1="' + padL + '" y1="' + yy.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + yy.toFixed(1) + '" stroke="rgba(255,255,255,.08)"/>');
      out.push('<text x="' + (padL - 8) + '" y="' + (yy + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="rgba(255,255,255,.45)">' + num(Math.round(val)) + '</text>');
    }
    var every = Math.max(1, Math.ceil(days.length / 6));
    days.forEach(function (d, i) {
      if (i % every) return;
      out.push('<text x="' + x(i).toFixed(1) + '" y="' + (h - 8) + '" text-anchor="middle" font-size="10" fill="rgba(255,255,255,.45)">' + d.slice(5) + '</text>');
    });
    series.forEach(function (s) {
      var pts = s.data.map(function (v, i) { return x(i).toFixed(1) + ',' + y(v).toFixed(1); }).join(' ');
      out.push('<polyline points="' + pts + '" fill="none" stroke="' + s.color + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"' + (s.dash ? ' stroke-dasharray="4 3"' : '') + '/>');
      if (days.length <= 45) {
        s.data.forEach(function (v, i) {
          out.push('<circle cx="' + x(i).toFixed(1) + '" cy="' + y(v).toFixed(1) + '" r="2.4" fill="' + s.color + '"/>');
        });
      }
    });
    out.push('</svg>');
    return out.join('');
  }

  function table(title, sub, rows, cols, keyOf, labelOf) {
    var h = ['<div class="td-h">' + esc(title) + '<small>' + esc(sub) + '</small></div>'];
    if (!rows || !rows.length) {
      h.push('<div class="td-empty">暂无数据</div>');
      return h.join('');
    }
    h.push('<table class="td-t"><thead><tr><th>' + esc(cols[0]) + '</th><th class="n">浏览</th><th class="n">会话</th></tr></thead><tbody>');
    rows.forEach(function (r) {
      h.push('<tr><td>' + labelOf(r) + '</td><td class="n">' + num(r.count) + '</td><td class="n">' + num(r.uniques) + '</td></tr>');
    });
    h.push('</tbody></table>');
    return h.join('');
  }

  // 按域名汇总：host_views 是「域名 → 日期 → {count, uniques}」的累积结构
  function hostStats(d) {
    var hv = d.host_views || {};
    var arr = Object.keys(hv).map(function (h) {
      var days = hv[h] || {};
      var pv = 0, uv = 0, series = {};
      Object.keys(days).forEach(function (k) {
        var c = days[k].count || 0;
        pv += c;
        uv += days[k].uniques || 0;
        series[k] = { count: c, uniques: days[k].uniques || 0 };
      });
      return { host: h, count: pv, uniques: uv, series: series };
    }).filter(function (x) { return x.count > 0 || x.uniques > 0; });
    arr.sort(function (a, b) { return b.count - a.count; });
    return arr;
  }

  function hostTable(arr) {
    var h = ['<div class="td-h">按域名<small>全部累积 · 同一 RUM 站点下的所有子域，点一行切换上方曲线</small></div>'];
    if (!arr.length) {
      h.push('<div class="td-empty">暂无分域名数据</div>');
      return h.join('');
    }
    var total = arr.reduce(function (s, x) { return s + x.count; }, 0) || 1;
    h.push('<table class="td-t td-hosts"><thead><tr><th>域名</th><th class="n">浏览</th><th class="n">会话</th><th class="n">占比</th></tr></thead><tbody>');
    arr.forEach(function (r, i) {
      var pct = (r.count / total * 100).toFixed(1) + '%';
      h.push('<tr data-host="' + esc(r.host) + '" data-idx="' + i + '" style="cursor:pointer">'
        + '<td>' + esc(r.host) + '</td><td class="n">' + num(r.count) + '</td>'
        + '<td class="n">' + num(r.uniques) + '</td><td class="n">' + pct + '</td></tr>');
    });
    h.push('</tbody></table>');
    return h.join('');
  }

  function render(d) {
    var days = Object.keys(d.views || {}).sort();
    var hasData = days.some(function (k) { return (d.views[k] || {}).count > 0; });
    var pv = days.map(function (k) { return (d.views[k] || {}).count || 0; });
    var uv = days.map(function (k) { return (d.views[k] || {}).uniques || 0; });

    var html = ['<style>' + STYLE + '</style>'];
    html.push('<p style="opacity:.7;margin:0 0 4px">本站访问统计'
      + '不使用 cookie、不采集个人身份信息、不做跨站追踪，只保留按天聚合的浏览量与来源。'
      + '口径：<code>xcoco.cc</code> 整个域名下的<b>所有子域</b>（含 km / zf / ai / aut 等），数据自 RUM 站点建立当天开始累积。</p>');

    html.push('<div class="td-cards">'
      + card('累计浏览量', num(d.total_views), 'PV')
      + card('累计访问次数', num(d.total_uniques_sum_daily), '按日累计的会话数')
      + card('统计天数', num(d.days_tracked), '天')
      + card('数据更新', (d.updated || '').slice(5, 10), (d.updated || '').slice(11, 16) + ' UTC')
      + '</div>');

    var hosts = hostStats(d);
    html.push(hostTable(hosts));

    if (days.length) {
      var series = [
        { name: '浏览量 PV', color: '#38bdf8', data: pv },
        { name: '访问次数', color: '#34d399', data: uv, dash: true }
      ];
      html.push('<div class="td-h">每日趋势 <small>' + d.first_day + ' 起 · 共 ' + days.length + ' 天</small></div>');
      html.push('<div class="td-chart"><div class="td-legend">'
        + '<span><i style="background:#38bdf8"></i>页面浏览量 PV</span>'
        + '<span><i style="background:#34d399"></i>访问次数（会话）</span>'
        + '</div><div id="td-svg"></div><small id="td-host-note" style="opacity:.55;display:block;padding:2px 8px 6px">当前曲线：全部子域合计</small></div>');
    }

    html.push(table('热门页面', '最近 30 天', d.paths || [], ['页面'], null, function (r) {
      return '<a href="' + esc(r.path) + '">' + esc(r.path) + '</a>';
    }));

    html.push('<div class="td-2col">');
    html.push(table('流量来源', '最近 30 天', d.referrers || [], ['来源'], null, function (r) {
      return esc(r.referrer);
    }));
    html.push(table('访客地区', '最近 30 天', d.countries || [], ['国家 / 地区'], null, function (r) {
      return esc(r.country);
    }));
    html.push('</div>');

    html.push(table('设备类型', '最近 30 天', d.devices || [], ['设备'], null, function (r) {
      return esc(r.device);
    }));

    html.push('<div class="td-note">'
      + '历史数据由每日快照累积在仓库里（<code>data/traffic.json</code>），只增不减。'
      + '"会话"指访问次数，同一访客当天多次访问会计多次，因此不等同于严格意义的独立访客数。'
      + (hasData ? '' : '<br><b>暂无统计数据</b> —— 采集尚未启用（看板与累积逻辑已就绪，接上采集后这里会按天出现曲线）。')
      + '</div>');

    root.innerHTML = html.join('');
    var box = document.getElementById('td-svg');
    if (box && days.length) box.innerHTML = lineChart(days, series, 780, 240);

    // 点「按域名」的某一行 → 上方曲线切到该域名
    root.querySelectorAll('.td-hosts tbody tr').forEach(function (tr) {
      tr.addEventListener('click', function () {
        var host = tr.getAttribute('data-host');
        var target = hosts.filter(function (x) { return x.host === host; })[0];
        if (!box || !target) return;
        var keys = Object.keys(target.series).sort();
        box.innerHTML = lineChart(keys,
          [{ name: host + ' PV', color: '#38bdf8', data: keys.map(function (k) { return target.series[k].count; }) },
           { name: host + ' 会话', color: '#34d399', data: keys.map(function (k) { return target.series[k].uniques; }), dash: true }],
          780, 240);
        root.querySelectorAll('.td-hosts tbody tr').forEach(function (x) { x.style.background = ''; });
        tr.style.background = 'rgba(56,189,248,.12)';
        var note = document.getElementById('td-host-note');
        if (note) note.textContent = '当前曲线：' + host + '（再点表格其他行可切换）';
      });
    });
  }

  function card(k, v, u) {
    return '<div class="td-card"><div class="k">' + esc(k) + '</div><div class="v">' + v
      + '<span class="u">' + esc(u) + '</span></div></div>';
  }

  fetch('/data/traffic.json', { cache: 'no-store' })
    .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(render)
    .catch(function (e) {
      root.innerHTML = '<div class="td-empty">数据还没生成（' + esc(e.message) + '）。<br>'
        + '看板依赖 <code>data/traffic.json</code>，由 GitHub Actions 每天自动更新。</div>';
    });
})();