/* 站点状态探测：读 Pages Function /api/health，把卡片上的状态点染成实时颜色 */
(function () {
  var els = document.querySelectorAll('[data-host]');
  if (!els.length) return;

  function mark(dot, v) {
    if (!dot) return;
    var cls = (v.code >= 200 && v.code < 400) ? 'ok'
      : (v.code === 401 || v.code === 403) ? 'warn' : 'bad';
    dot.className = 'dot ' + cls;
    dot.title = (v.code ? 'HTTP ' + v.code : '不可达') + (v.ms >= 0 ? ' · ' + v.ms + 'ms' : '');
  }

  fetch('/api/health', { cache: 'no-store' })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      var map = (d && d.hosts) || {};
      els.forEach(function (el) {
        var v = map[el.getAttribute('data-host')];
        if (v) mark(el.querySelector('.dot'), v);
      });
      var ts = document.getElementById('health-ts');
      if (ts && d && d.checked) {
        ts.textContent = '状态：实时探测（' + new Date(d.checked).toLocaleTimeString('zh-CN', { hour12: false }) + '）';
      }
    })
    .catch(function () {});
})();
