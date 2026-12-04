/**
 * 联系入口点击统计：GET /api/clicks?days=30
 *
 * 给 /stats/ 用。只统计 is_public=1 的 slug（内测渠道不进看板）。
 * 返回：各渠道的 jump/view/copy 次数、按分组汇总、按天趋势、国家分布、最近一次点击。
 */
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store, max-age=0',
      'access-control-allow-origin': '*',
    },
  });

export async function onRequest(context) {
  const db = context.env.DB;
  if (!db) return json({ error: 'D1 binding missing' }, 500);

  const url = new URL(context.request.url);
  const days = Math.min(Math.max(parseInt(url.searchParams.get('days') || '30', 10) || 30, 1), 180);
  const since = new Date(Date.now() - days * 86400000).toISOString();

  const [chan, daily, ctry, grp, last] = await Promise.all([
    db
      .prepare(
        `SELECT c.slug, s.name, s.grp,
                SUM(CASE WHEN c.kind='jump' THEN 1 ELSE 0 END) AS jump,
                SUM(CASE WHEN c.kind='view' THEN 1 ELSE 0 END) AS view,
                SUM(CASE WHEN c.kind='copy' THEN 1 ELSE 0 END) AS copy,
                COUNT(*) AS total
           FROM clicks c
           JOIN services s ON s.slug = c.slug AND s.is_public = 1
          WHERE c.ts >= ?
          GROUP BY c.slug
          ORDER BY total DESC`
      )
      .bind(since)
      .all(),
    db
      .prepare(
        `SELECT substr(c.ts,1,10) AS d,
                SUM(CASE WHEN c.kind='jump' THEN 1 ELSE 0 END) AS jump,
                SUM(CASE WHEN c.kind='view' THEN 1 ELSE 0 END) AS view,
                SUM(CASE WHEN c.kind='copy' THEN 1 ELSE 0 END) AS copy
           FROM clicks c
           JOIN services s ON s.slug = c.slug AND s.is_public = 1
          WHERE c.ts >= ?
          GROUP BY d ORDER BY d`
      )
      .bind(since)
      .all(),
    db
      .prepare(
        `SELECT c.country AS country, COUNT(*) AS n
           FROM clicks c
           JOIN services s ON s.slug = c.slug AND s.is_public = 1
          WHERE c.ts >= ? AND c.country != ''
          GROUP BY country ORDER BY n DESC LIMIT 12`
      )
      .bind(since)
      .all(),
    // 按分组汇总：一眼看出「人工」和「机器人」各自吃掉多少
    db
      .prepare(
        `SELECT s.grp AS grp,
                SUM(CASE WHEN c.kind='jump' THEN 1 ELSE 0 END) AS jump,
                SUM(CASE WHEN c.kind='view' THEN 1 ELSE 0 END) AS view,
                SUM(CASE WHEN c.kind='copy' THEN 1 ELSE 0 END) AS copy,
                COUNT(*) AS total
           FROM clicks c
           JOIN services s ON s.slug = c.slug AND s.is_public = 1
          WHERE c.ts >= ?
          GROUP BY s.grp ORDER BY total DESC`
      )
      .bind(since)
      .all(),
    db
      .prepare(
        `SELECT MAX(c.ts) AS ts
           FROM clicks c
           JOIN services s ON s.slug = c.slug AND s.is_public = 1
          WHERE c.ts >= ?`
      )
      .bind(since)
      .first(),
  ]);

  const channels = (chan.results || []).map((r) => ({
    slug: r.slug,
    name: r.name,
    group: r.grp,
    jump: r.jump || 0,
    view: r.view || 0,
    copy: r.copy || 0,
    total: r.total || 0,
  }));
  const sum = (k) => channels.reduce((n, c) => n + c[k], 0);

  return json({
    days,
    since,
    total: { jump: sum('jump'), view: sum('view'), copy: sum('copy'), all: sum('total') },
    channels,
    daily: (daily.results || []).map((r) => ({
      date: r.d,
      jump: r.jump || 0,
      view: r.view || 0,
      copy: r.copy || 0,
    })),
    countries: (ctry.results || []).map((r) => ({ country: r.country, n: r.n })),
    byGroup: (grp.results || []).map((r) => ({
      group: r.grp,
      jump: r.jump || 0,
      view: r.view || 0,
      copy: r.copy || 0,
      total: r.total || 0,
    })),
    last: (last && last.ts) || null,
  });
}
