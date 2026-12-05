# xcoco 站点架构

> 最后更新：2026-12-04（第二轮改进：后台分组串组修复 / 首页秒开 / 构建链收敛） · 面向「下次接手的 AI / 人」：读完这一篇就能直接动手，不需要翻聊天记录。

---

## 0. 三十秒速览

| 是什么 | 在哪 |
|---|---|
| 站点 | `https://xcoco.cc`（Cloudflare Pages 项目 `xcoco-blog`） |
| 源码工程 | `/vol1/1000/Harness/blog-src` |
| 产物仓 | `xcoco-hub/xcoco-hub.github.io`（main） |
| 预览域 | `https://breeze88-blog.pages.dev`（subdomain 由创建时固定，改名/重连都不会变） |
| 数据 | Cloudflare **D1** 库 `xcoco-services`（services 16 条 / groups 5 条） |
| 页面 | 5 个纯静态 HTML + 手写 sitemap，Hexo 只当构建器（空主题 `themes/none`） |
| 后台 | `/rich100x/`，Cloudflare Access 保护（GitHub 登录） |
| 联系入口 | 卡片只放 `/go/<slug>`，账号/深链全在服务端（见 §4.3） |
| 构建 | `bash tools/build.sh`（快照 → 生成 → 版本串 → 死链） |
| 部署 | `bash tools/deploy.sh --msg "说明"`（默认会先构建） |
| 凭据 | `/vol1/@appshare/Harness/.secrets/`（github-token / cloudflare-api-token / cloudflare-account-id / cloudflare-site-tag） |

---

## 1. 全景

```
                        ┌──────────────────────────────┐
        浏览器  ───────▶ │  Cloudflare (DNS + CDN + WAF) │
                        └───────┬──────────────┬────────┘
                  xcoco.cc / www│              │  *.xcoco.cc（泛解析）
                                ▼              ▼
                    ┌───────────────────┐  ┌─────────────────────────┐
                    │ Cloudflare Pages  │  │ 甲骨文 ARM 170.9.27.60   │
                    │ 项目 xcoco-blog    │  │ openresty + 1Panel       │
                    │  ├ 5 个静态页       │  │  km  独角数卡（卡密商城） │
                    │  ├ 4 个 Functions  │  │  zf  彩虹易支付          │
                    │  └ 绑定 D1         │  │  1p  1Panel 面板         │
                    └─────────┬─────────┘  │  aut autMan 机器人       │
                              │            │  ai / a2a / pm / api     │
                              ▼            └─────────────────────────┘
                    ┌───────────────────┐
                    │ D1 xcoco-services │◀── /rich100x/ 后台读写
                    └─────────▲─────────┘
                              │ 构建期导出静态快照
                    ┌─────────┴─────────┐
                    │ data/services.json │──▶ 首页秒开（边缘缓存 30 天）
                    └───────────────────┘

                    GitHub Actions（每日 01:17 UTC 抓 CF RUM → data/traffic.json）
```

---

## 2. 页面（全部 `skip_render`，不套主题）

| 路径 | 源文件 | 说明 |
|---|---|---|
| `/` | `source/index.html` | 服务台。**构建期把服务快照与状态快照内联进 HTML**，首屏零请求；空闲后再异步校正 |
| `/about/` | `source/about/index.html` | 关于 |
| `/shop/` | `source/shop/index.html` | 商城说明 |
| `/stats/` | `source/stats/index.html` | 流量看板（`noindex`，读 `data/traffic.json`） |
| `/rich100x/` | `source/rich100x/index.html` | 管理台（Access 保护，`noindex`） |
| `/404.html` | `source/404.html` | 自定义 404 |
| `/sitemap.xml` | `source/sitemap.xml` | **手写**，只列 `/` `/shop/` `/about/` |
| `/go/<slug>` | `functions/go/[slug].js` | **联系入口中转**：302 跳转 / 唤起页 / 扫码页，按记录自动决定 |
| `/go/` | `functions/go/index.js` | 入口索引（自查用，`noindex`） |
| `/data/services.json` | 构建期生成 | 服务清单快照，别手改 |
| `/data/traffic.json` | Actions 独占 | 流量数据，别手改（`deploy.sh` 会跳过它） |

- 共用样式：`source/css/nav.css`（约 7.5 KB，亮/暗色自适应，含 `.btn` / `.toast` 通用件）
- `_config.yml` 的 `skip_render` 必须包含：`index.html`、`404.html`、`sitemap.xml`、`rich100x/**`、`stats/**`、`about/**`、`shop/**`
- `theme: none`（`themes/none` 是空主题，只为满足 Hexo 的结构要求）
- 构建产物：**约 168 KB / 16 个文件 / 几毫秒**。任何体积暴涨都说明有主题资源被误复制进来

---

## 3. 数据层（D1）

库：`xcoco-services`，uuid `72ed5906-d3eb-402a-9c38-65ff9899343d`
绑定：Pages 项目 → `deployment_configs.{production,preview}.d1_databases = {"DB": {"id": "<uuid>"}}`

```sql
services(id, name, url, probe, descr, icon, color, grp, is_public, ord, updated_at)
groups(id, name, ord, icon, updated_at)
```

- 字段映射：`descr→desc`、`grp→group`、`is_public→public`、`ord→order`（避开 SQL 关键字）
- `services.grp` 引用 `groups.id`；`is_public=1` 才会出现在前台
- `probe` 非空才会参与状态探测
- 删分组时组内服务转到 `other`；`other` 组禁止删除
- 当前分组：`business 业务 / server 服务器 / bot 接口 / contact 联系 / other 其它`
- **分组白名单只能来自 `groups` 表**（`validGroups()`），写死在代码里会把新分组静默改掉，见 §9 坑 10

**为什么是 D1 不是 KV**：KV 写入→全球生效实测要 **近 4 分钟**；D1 读主库强一致，**实测 3 秒**。KV 绑定（`SERVICES`）还留着当回退，代码已不用。

本地直连 D1 查数据（不用打开后台）：

```bash
cd /vol1/@appshare/Harness/.secrets
curl -s -X POST "https://api.cloudflare.com/client/v4/accounts/$(cat cloudflare-account-id)/d1/database/72ed5906-d3eb-402a-9c38-65ff9899343d/query" \
  -H "Authorization: Bearer $(cat cloudflare-api-token)" -H 'content-type: application/json' \
  --data '{"sql":"SELECT id,name,grp,is_public,ord FROM services ORDER BY ord"}'
```

---

## 4. API 层（Pages Functions）

| 路由 | 文件 | 保护 | 作用 |
|---|---|---|---|
| `GET /api/services` | `functions/api/services.js` | 公开 | 返回 `is_public=1` 的服务 + 有服务的分组 |
| `GET /api/health` | `functions/api/health.js` | 公开 | 探测 `probe` 非空的地址。`?scope=public` 只探公开服务；结果在 D1 `cache` 表缓存 45 秒 |
| `GET/POST/PUT/DELETE /rich100x/api/services` | `functions/rich100x/api/services.js` | Access | 服务 CRUD |
| `GET/POST/PUT/DELETE /rich100x/api/groups` | `functions/rich100x/api/groups.js` | Access | 分组 CRUD |
| `GET /go/<slug>` | `functions/go/[slug].js` | 公开 | 联系入口中转（302 / 唤起页 / 扫码页）+ 埋点 |
| `POST /api/click` | `functions/api/click.js` | 公开 | 「复制号码」埋点（10 秒内同 slug+UA 去重） |
| `GET /api/clicks?days=30` | `functions/api/clicks.js` | 公开 | 联系入口点击统计（给 `/stats/` 用） |

**接口必须放在 `/rich100x/api/*` 下**：Cloudflare Access 的会话按 application 隔离，若单独保护 `/admin-api`，用户登录管理台后还会被要求二次授权，浏览器跟随跨域重定向会被 CORS 拦，页面表现为「一直读取中」。

前端请求全部带 `?t=Date.now()` 且 `cache: no-store`（后台尤其需要，D1 强一致但边缘仍可能缓存 GET）。

### 4.0 首屏为什么零请求（2026-12-04 提速）

以前首屏要等三个请求：CSS、`data/services.json`、`/api/services`，再加上 `/api/health` 的 12 个外部探测。现在构建期把该内联的都内联了：

| 手段 | 省掉什么 | 实现 |
|---|---|---|
| `nav.css` 内联进 `<style>` | 1 个 CSS 往返（移动网常 100–300ms） | `tools/inline.py` |
| 服务快照内联成 `<script type="application/json" id="boot-services">` | 1 个 JSON 往返 + 等待接口 | 同上 |
| 状态快照内联成 `boot-health` | 首屏一片灰点、要等探测 | 同上（构建期 curl 一次 `/api/health?scope=public`） |
| 接口刷新推迟到 `requestIdleCallback` | 跟首屏抢带宽 | `source/index.html` |

结果：**首屏 0 个网络请求**就画出全部卡片和状态点，之后空闲时再异步校正（数据仍以 D1 为准）。

### 4.1 首页为什么还要一份静态快照

`/api/services` 每次要过一次 Worker 冷启动 + D1 往返，实测 0.3–1 秒，网络差的时候更久，期间首页只有「正在读取服务列表…」。所以构建期用 `tools/snapshot-services.py` 把同一份 JSON 落到 `data/services.json`（约 1.4 KB，边缘缓存 30 天）：

1. 页面加载 → 并行拉 `data/services.json`（快）与 `api/services`（准）
2. 快照先到 → 立刻画出卡片
3. 接口后到 → 用接口数据覆盖（`live=true` 之后快照不再覆盖）

**数据仍然以 D1 为准**：后台改完，用户刷新一次页面就会被接口结果刷新；快照只影响「还没拿到接口数据的那几百毫秒」，以及接口整体挂掉时的兜底。因此快照过期不是事故，只是兜底内容旧。

### 4.2 状态探测

- 目标来自 D1（`probe` 非空），新增服务自动纳入；同一 URL 只探一次
- **`?scope=public` 只探 `is_public=1`**（首页用），比全量少一半外部请求
- **结果在 D1 `cache` 表存 45 秒**：首页每次刷新都会问一次，没必要每次真探；命中时返回 `{cached:true, age}`
- 5 秒超时，`redirect: manual`（302 也算活着），必须带 `Accept`（彩虹易支付对空 Accept 直接 404）
- 探测 URL 每次带**随机** `xcoco_health=<rand>`，避免落到 CF 缓存；`cf.cacheTtl` 不要再写 0（最小合法值 60，见坑 3）
- 首页把探测结果在 `sessionStorage` 里复用 60 秒：刷新页面不会重新打 12 个请求

### 4.25 排序（2026-12-05）

前台顺序 = `ORDER BY ord, name`，所以排序只需要动 `ord` 一列，前台零改动。

后台入口：

- 服务行左侧 `↑ ↓`（同组内上移/下移）+ 右侧「置顶」
- 分组区块的 `↑ ↓`
- 组内显示序号 1/2/3，确认顺序真的生效

接口是**「按数组顺序重排整组」**，不是「交换两个 ord」：

```
POST /rich100x/api/order
{ "kind": "services", "group": "contact", "ids": ["qq-group", "kf"] }
{ "kind": "groups",   "ids": ["business", "server", "bot", "contact", "robot", "other"] }
```

为什么不用交换：历史数据大量 `ord=100`，交换两个相同值等于没换，并发下还会互相覆盖。整组重排幂等、可重复提交。

实现要点：

- `db.batch()` 一次写完，要么全成功要么全不动
- 校验 ids **数量与该组服务数一致**且**都属于该组**——漏传会让没出现在数组里的卡片保持旧值，顺序就乱了
- `ord` 步长 10，留出手动插入的余地
- 前端**乐观更新**：本地改 `order` 立即重绘，请求失败再 `load()` 回滚
- `render()` 里组内按 `order` 排序（不排的话乐观更新只改了值、界面不会动）
- 新建服务的 `ord` = 该组 `MAX(ord) + 10`（以前一律 100，导致新卡片实际按名字排）

历史数据规范化见 `tools/sql/2026-12-05-normalize-ord.sql`：按「当前实际显示顺序」重写为 10/20/30…，用户看到的顺序不变，但从此可逐条调整。

**首页首屏的顺序从哪来**（2026-12-05 修）：

1. `localStorage['xcoco.services.v1']` —— **后台每次 render 都会把当前真实数据写进去**（只写 `is_public=1`，且按「分组顺序 + 组内 order」排好）。所以后台改完顺序，本人刷新首页**立刻**就是新顺序。
2. 没有 localStorage（新访客/清过缓存）→ 用构建期内联快照。
3. 接口 `/api/services` **立刻发**，不再等 `requestIdleCallback`（以前 `timeout:1500`，慢设备上要等一两秒才校正，表现就是「刷新后顺序没生效，过一会儿才变」）。只有状态探测还放在空闲时。

内容签名里包含 `order` 值，所以接口返回的新顺序仍会生效（不会被「内容相同就不重渲染」挡住）；`#app` 上有 0.18s 淡入（`repaintIn`）减轻跳变。

**新访客的首屏顺序仍可能滞后到下次部署**——因为内联快照是构建期产物，只有本地 `bash tools/deploy.sh` 才会重新生成。要让所有人立刻正确，需要把首页改成 Function 动态注入（代价是失去静态页与边缘缓存的优势），目前没做。

### 4.3 联系入口（数据驱动，加渠道不用改代码）

「联系我」和「机器人」两类卡片**只放一个 href：`/go/<slug>`**。账号、深链全在 D1 里，首页 HTML 和 `/api/services` 都不出现（爬虫拿不到，`value` 字段被有意排除在公开接口之外）。

`services` 表为此加了 4 列：

```sql
value    -- 可复制内容：QQ号 / @username / 群号 / wxid
slug     -- 中转标识，全局唯一，只允许 [a-z0-9-]
url_web  -- 桌面备用链接（可选）：主链接是 scheme 时，桌面端跳这里
note     -- 卡片上那一行小字：「通常 10 分钟内回复」「自动应答」
```

> 二维码列（`qr`）已于 2026-12-04 按需求删除：拖慢首页、视觉也乱，
> 联系入口只保留「跳转 + 可复制账号」两条路径。

`/go/<slug>` 的行为**按 `url` 的形态自动推导**，没有额外的 action 字段：

| `url` / `url_web` | 响应 | 埋点 |
|---|---|---|
| `url` 是 `http(s)://` | 全平台 **302 直接跳** | `jump` |
| `url` 是自定义 scheme，**手机** | **200 唤起页**：JS 唤起 App + 「打开 App」按钮 + 账号复制 | `view` |
| `url` 是自定义 scheme，**桌面** | 有 `url_web` → 302 过去；没有 → 唤起页（只给账号复制） | `jump` / `view` |
| `url` 空 | 有 `url_web` → 302；没有 → 只有账号复制的兜底页 | `jump` / `view` |
| slug 不存在 / `is_public=0` | 404 | 不记 |

**为什么要 `url_web`**：自定义 scheme 在桌面端点了没反应。Q 群这种「手机能唤起群名片、桌面有官方网页」的入口，两条链接各管一头，比全平台 302 到网页或全平台唤起都稳。

`/go` 的查询结果在 Worker 进程内缓存 60 秒（`rowCache`）：`/go` 的流量特征是同一个 slug 被反复点，这层缓存省掉绝大部分 D1 往返。

**为什么自定义 scheme 不 302**：302 到未知 scheme 各家浏览器行为不一致（Chrome 弹外部协议框、Safari 吞掉、WebView 直接拦），而且 302 之后**没法兜底**，用户就卡白屏。唤起页能兜住。

当前渠道：

| slug | 名称 | 分组 | 行为 | 目标 |
|---|---|---|---|---|
| `kf` | QQ | 联系我 | 唤起页 | `mqqapi://card/show_pslcard`（打开名片，点「加好友」） |
| `qq-group` | Q 群 | 联系我 | 唤起页 / 桌面 302 | `mqqapi://…card_type=group`（群号 1138793319）；`url_web` = `https://qm.qq.com/q/3PMJrbxi1W` |
| `bot-qq` | QQ 机器人 | 机器人 | 唤起页 | `mqqapi://card/show_pslcard`（机器人就是普通 QQ 号） |
| `bot-tg` | TG 机器人 | 机器人 | 302 跳转 | `https://t.me/King8866_bot?start=kf` |

**以后加渠道（TG 客服 / 微信 / 邮箱 / 微信机器人）**：后台「+ 添加服务」填 3 个字段即可，不用改代码、不用碰 Functions：

1. 名称、图标字、配色、分组
2. `slug`（`/go/<slug>` 用，全局唯一）
3. 链接（能跳就填 https，只能唤起就填 scheme，只能复制账号就留空）+ 可复制内容

埋点表：

```sql
clicks(id, slug, ts, kind, ua, ref, country)   -- kind: jump|view|copy；ua 只存家族，不存原始 UA
```

`/stats/` 底部的「联系入口点击」读 `/api/clicks?days=30`，分四块：

1. **四个数字**：合计 / 跳转 / 落地页 / 复制账号
2. **按分组**：`联系我` 与 `机器人` 各自的占比条 —— 直接回答「机器人有没有把咨询分流掉」
3. **按天**：最近 14 个有点击的日期，条形长度=当天次数
4. **按入口**：名称 + 分组标签 + slug + 三列明细 + 占比条；标题行带「最近一次点击」时间

口径：「跳转」= 点开直接 302 走（Q 群、TG）；「落地页」= 停在唤起页/复制页（QQ、QQ 机器人）；「复制」= 点了复制账号。
`jump`/`view` 由 `/go` 自己写；`copy` 是前端行为，落地页复制成功后 `POST /api/click`（同 slug + 同 UA 家族 10 秒内去重）。

---

## 5. 鉴权（Cloudflare Access）

| 项 | 值 |
|---|---|
| 应用 | `xcoco 管理台`，id `565df51e-2077-4352-8b36-d5d19c495817` |
| 保护路径 | `xcoco.cc/rich100x`（前缀，含 `/rich100x/api/*`） |
| 身份源 | GitHub OAuth App `xcoco admin` + 邮箱一次性验证码兜底 |
| 策略 | 只放行 `liusong1597@outlook.com` 与 `140572092+Breeze88-hub@users.noreply.github.com` |
| 会话 | 730 小时（30 天） |
| 登录域 | `rich100x.cloudflareaccess.com` |

- OAuth App 的 callback 必须是 `https://rich100x.cloudflareaccess.com/cdn-cgi/access/callback`
- Access 策略的 `include` **不支持 `github` 规则类型**（会报 `unknown rule type`），限制身份靠**邮箱匹配**
- 客户端证书 / WARP 也可用，但当前用 GitHub 登录

---

## 6. 部署链路

```
本地 /vol1/1000/Harness/blog-src
   │ bash tools/build.sh
   │   1. tools/snapshot-services.py   D1 → source/data/services.json
   │   2. npx hexo generate            → public/（168KB / 16 文件）
   │   3. tools/stamp-assets.py        /css/nav.css → /css/nav.css?v=<内容哈希>
   │   4. tools/deadlink.py            死链必须为 0，否则构建失败
   ▼
bash tools/deploy.sh [--dry-run] [--no-build] [--msg "..."]
   │ clone 产物仓 → rsync public/ → 同步 functions/ .github/ tools/ ARCHITECTURE.md
   │ → commit → push（ssh）
   ▼
GitHub  xcoco-hub/xcoco-hub.github.io  (main)
   │ webhook
   ▼
Cloudflare Pages 项目 xcoco-blog  → 自动构建 → xcoco.cc
```

`deploy.sh` 的关键行为：

- 默认先跑 `tools/build.sh`；`--no-build` 才直接推现有 `public/`
- `rsync --delete` 会把产物仓里多余的文件删掉，所以 **`public/` 是唯一事实来源**
- 排除项：`data/traffic.json`（由 Actions 独占）、`.github/`（workflow 本体）
- 用 `--chmod=D755,F755` 对齐产物仓历史权限（NAS 新建文件默认 700）
- 额外同步：`functions/`（必须在仓库根才生效）、`.github/`、`tools/fetch-cf-analytics.py`、`tools/fetch-traffic.py`、`ARCHITECTURE.md`
- 推完轮询 `https://xcoco.cc/`（最多 3 分钟），再逐条打印真实路径的状态码；**不要再去查 `breeze88-hub.github.io` 或 `/categories/` `/tags/` `/atom.xml`**，博客下线后那些路径不存在，只会误报部署失败

另一条独立链路：**流量数据**由 GitHub Actions `traffic-snapshot` 每日 UTC 01:17 抓 Cloudflare RUM（`rumPageloadEventsAdaptiveGroups`），用 GitHub Contents API 提交 `data/traffic.json`。

---

## 7. 缓存策略（三轮踩坑后的最终版）

| 对象 | 策略 | 原因 |
|---|---|---|
| HTML | **边缘 60 秒**（Cache Rule `html-edge-60s`），浏览器 `max-age=0, must-revalidate` | 重复访问直接命中边缘；浏览器端不缓存，部署后最多 1 分钟生效 |
| 静态资源 `.css/.js/字体/图片` | 边缘 30 天（Cache Rule `static-assets`，浏览器 4 小时） | 省带宽；**引用必须带内容指纹**，已由 `stamp-assets.py` 自动加 `?v=` |
| `data/services.json` | 同静态资源 | 小、几乎不变；过期也只是兜底数据旧 |
| `/api/*` `/rich100x/api/*` | `no-store` | 数据要实时 |
| `aut.xcoco.cc` | 例外不缓存 | autMan 会话接口不能用 CDN 缓存 |

当前 zone 上有 4 条 Cache Rules（顺序即优先级）：

| 规则 | 表达式要点 | 行为 |
|---|---|---|
| `aut bypass` | `http.host eq "aut.xcoco.cc"` | 不缓存（autMan 会话接口） |
| `api-bypass` | `/api/`、`/rich100x/api/` 前缀 | 不缓存 |
| `static-assets` | 按扩展名（css/js/字体/图片…） | 边缘 30 天 |
| `html-edge-60s` | 主机 ∈ {xcoco.cc, www, pages.dev} 且路径以 `/` 或 `.html` 结尾，排除 `/api/` `/go/` `/rich100x/` `/data/` | 边缘 60 秒 |

ruleset id `8a5ae4cdc57a4fc29ce7ca7777d3f7cb`，zone `160afaa06c58cdc9bffc7904e270906b`。

**注意**：表达式里**不能用 `matches`（正则）**——需要 Business 套餐，免费版会报 `not entitled: the use of operator Matches is not allowed`。用 `ends_with` / `starts_with` / `http.host in {…}` 表达同样语义。

---

## 8. 流量看板

- 数据源：Cloudflare Web Analytics (RUM)，site_tag `76abb682a6f546deb1993375781dbd9e`（zone 级，含所有子域）
- 采集：`tools/fetch-cf-analytics.py`，workflow 命令 `--days 30 --out data/traffic.json`
- 展示：`/stats/` 只显示**流量总量**；来源按类别汇总（直接访问 / 站内跳转 / 外部站点），**不显示具体域名**；热门页面用白名单只留本站公开路径
- 状态探测：见 §4.2

---

## 9. 坑（每个都踩过，别再踩）

| # | 现象 | 根因 | 解法 |
|---|---|---|---|
| 1 | 改完页面/数据看不到效果 | Cache Rule 把无扩展名路径当 HTML 缓存 1 小时 | 已删除该规则；静态资源仍缓存 |
| 2 | 后台「一直读取中」 | 接口与页面分属两个 Access 应用，会话不通用 | 接口放到 `/rich100x/api/` 同前缀 |
| 3 | Worker 返回 500 `error 1101` | `kv.get(key, {cacheTtl: 0})` 非法（最小 60 秒） | 用 D1；`cf.cacheTtl` 也别写 0 |
| 4 | 外链按钮变成一行蓝字 | 主题/Hexo 过滤给外链 `<a>` 注入 `class="link"`，与手写 class 冲突（重复 class 属性，浏览器只认第一个） | 样式挂在包裹层上 |
| 5 | 主题脚本改了 `.bak` 仍生效 | Hexo 加载 `themes/*/scripts/**` 下**所有文件**，不看扩展名 | 必须移出目录 |
| 6 | 构建产物突然 31MB | 主题的 `source/`（js/webfonts）被复制进 `public/` | 用空主题 `themes/none` |
| 7 | 部署后 chmod 噪音上百个 mode 变更 | NAS 新建文件默认 700 | `deploy.sh` 已加 `--chmod=D755,F755` |
| 8 | `git clone` 偶发 `HTTP2 framing` 失败 | 网络层 | 改用 GitHub Contents API，或走 `deploy.sh` 的 ssh 通道 |
| 9 | `1p.xcoco.cc` 曾 000 连不上 | 服务/证书状态变化，非配置问题 | `/api/health` 会显示，按需排查源站 |
| 10 | 后台一改服务，分组「自己跑到其它」 | `functions/rich100x/api/services.js` 把分组白名单**写死**成 `['business','ops','bot','other']`，而真实分组是 `business/server/bot/contact/other`；连「对外/自用」开关（只发 `{public}`）都会带上旧 grp 被强制改成 `other` | 已改为读 `groups` 表校验（`validGroups()`），非法值才兜底 `other` |
| 11 | 死链检查报一条不存在的链 | `deadlink.py` 扫到了内联 `<script>` 里拼 HTML 的 `href="' + esc(s.url) + '"` | 扫描前先剥掉 `<script>/<style>`，并跳过含引号/加号/模板变量的值 |
| 12 | `robots.txt` 指向旧仓库域名 | 博客迁移后没改，`Sitemap:` 还写 `breeze88-hub.github.io` | 改成 `https://xcoco.cc/sitemap.xml`；sitemap 改手写（插件会漏 `skip_render` 页面，还把 `data/traffic.json` 当页面） |
| 13 | 改了 CSS 回访用户看不到 | 静态资源边缘缓存 4 小时，HTML 里的引用却**没有** `?v=` 版本串（文档写了要求，但没人实现） | `tools/stamp-assets.py` 构建期自动按内容哈希打 `?v=` |
| 14 | 首页首屏空一下 | 卡片全靠 `/api/services`，要等 Worker + D1 | 构建期快照 `data/services.json` 先画，接口后校（§4.1） |
| 15 | `mqqwpa://` 客服卡桌面点不动，号码还明文在 HTML 里 | 老协议 PC 端不响应；卡片直接写了 scheme | 改为 `/go/<slug>` 中转，号码移出 HTML（§4.3） |
| 16 | 302 到自定义 scheme 用户卡白屏 | 各家浏览器对未知 scheme 处理不一致，且 302 之后无法兜底 | 自定义 scheme 一律走「唤起页 + 2 秒兜底」，不 302 |
| 17 | QQ 卡片手机端点不动 | `wpa.qq.com/msgrd` 早已降级成**中间页**：先 302 到 `wpa_jump_page`，让用户选「唤起QQ客户端 / 唤起微信客户端 / 查看二维码」，不是直接进聊天 | 改 `mqqapi://card/show_pslcard`（打开名片，点「加好友」） |
| 18 | ~~扫码后页面又给你看同一张二维码~~ | 落地页把 `qr` 无条件渲染 | 二维码功能已整体移除（见欠债 10） |
| 19 | 内联脚本把后台页也改了 | `inline.py` 用 `f == "index.html"` 判断首页，`public/rich100x/index.html` 同名也被命中 | 改成比绝对路径 `== PUB/index.html` |
| 20 | 首屏状态点全是灰的 | 内联的健康数据在 `render()` 之前就 `paintHealth()`，那时 `cards` 还是空数组 | 先 `render()` 再 `paintHealth()`；并先置 `healthAsked` 避免重复请求 |
| 21 | 内联/版本串步骤漏改一部分页面 | `hexo generate` 是增量的，`public/` 里上一轮加了 `?v=` 的 HTML 不会被重写 | `build.sh` 先 `hexo clean`；正则也容忍 `?v=` |
| 22 | 首页状态小蓝点一会儿有一会儿没 | 两个原因叠加：①构建期快照用 `sort_keys` 写、接口按 SELECT 顺序返回，JSON 字符串必然不同 → 每次刷新都判成「数据变了」而重建 DOM；②重建后点变回无色的 `.dot`，要等 1 秒后接口回来才重新上色 | 签名改成「按 id 排序 + 显式字段」比较；`render()` 末尾用上一次的 `lastHealth` 立即回填；`.dot` 默认给灰底，过渡期不会看起来消失 |
| 23 | 加 Cache Rule 报 `not entitled: Matches` | `matches`（正则）是 Business 套餐功能 | 用 `ends_with` / `starts_with` / `http.host in {…}` 写等价表达式 |

---

## 10. 已知欠债

| # | 问题 | 建议 |
|---|---|---|
| 1 | ~~`zf.xcoco.cc` 返回 404~~ **已恢复（2026-12-04 实测 200）** | — |
| 2 | `ai.xcoco.cc`、`api.xcoco.cc` 返回 526 | **已定位（2026-12-04 只读排查）**：ARM 上这两个域**没有 vhost**，请求落到 `00.default.conf`（`server_name _` + `ssl_certificate data:$empty` + `ssl_ciphers aNULL`），TLS 握手必然失败 → CF 回 526。`ai` 的旧站点目录还在（`www/sites/ai.xcoco.cc/proxy/root.conf` 反代 `127.0.0.1:3000` 的 New API），但 3000 已无进程监听，vhost 也被移除；`api` 连目录都没有。**要恢复就得先有后端**（重开 New API 容器 + 重建 vhost），否则只能下掉卡片 |
| 3 | ~~客服QQ 卡片 `mqqwpa://` 桌面点不动~~ **已修**：首页把非 http 协议的卡片改成「点击复制号码 + 轻提示」 | — |
| 4 | ~~CF Pages 面板里仓库显示旧名~~ **已修（2026-12-04）**：断开 Git 连接后重连 `xcoco-hub/xcoco-hub.github.io` | — |
| 5 | KV namespace `xcoco-services` 仍绑定但代码不用 | 可删，留着当回退 |
| 6 | `themes/anzhiyu`（3.4MB）留在仓库作备份 | 可删 |
| 9 | ~~Q 群未开放~~ **已启用（2026-12-04）**：群号 `1138793319`，`url` 用群码解码出的官方短链 `qm.qq.com/q/3PMJrbxi1W`。短链有生命周期，失效时改 `url` 或清空走扫码页即可，`value`/`qr` 都留着兜底 |
| 10 | ~~二维码~~ **已按需求移除（2026-12-04）**：落地页、首页缩略图、后台字段、公开接口、快照工具全部去掉，`qr` 列已 `DROP`，图片与 `tools/gen-qr.py` 一并删除 |
| 11 | 预留渠道未建记录：TG 客服、微信、邮箱、微信机器人 | 后台加记录即可，schema 已支持（见 §4.3） |
| 7 | `svc-y6efdk`（`proxmox.rich100x.dpdns.org`）探测偶尔 5 秒超时 | dpdns.org 解析/家宽回源慢，可把该条 `probe` 留空或放宽超时 |
| 8 | 后台仍是 `prompt()/confirm()` 原生弹窗 | 移动端体验一般，可换页内表单；功能不受影响 |

---

## 11. 常见改动怎么下手

| 想改什么 | 怎么做 |
|---|---|
| 改页面文案/样式 | 编辑 `source/**` 或 `source/css/nav.css` → `bash tools/build.sh` → `bash tools/deploy.sh`（`?v=` 自动生成，不用手改） |
| 加/改服务卡片 | 打开 `/rich100x/`，用「+ 添加服务」；或直接改 D1 `services` 表 |
| 加/改分组 | `/rich100x/` 顶部「分组」区块（↑↓ 调序 / 改名 / 删除 / 新建）；新分组立刻可用，不用改代码 |
| 调卡片顺序 | 每个服务行左侧 `↑ ↓`，右侧「置顶」；只在**同组内**生效，跨组请改卡片的「分组」下拉 |
| 改状态探测目标 | 编辑卡片里的「状态探测地址」（`probe`） |
| 改缓存行为 | Zone → Rules → Cache Rules（ruleset 见 §7） |
| 改流量采集 | `.github/workflows/traffic.yml` + `tools/fetch-cf-analytics.py` |
| 换主题/加渲染页面 | 需要给 `themes/none` 补 layout，或换回真主题（注意产物会暴涨） |
| 只想快速看线上数据 | 见 §3 的 curl 直连 D1 |

---

## 12. 验收清单（改完必跑）

```bash
cd /vol1/1000/Harness/blog-src
bash tools/build.sh                       # 快照 + 生成 + 内联 + 版本串 + 死链（死链必须 0）
# 期望输出：内联 6 个 HTML（CSS 5 个）、首页数据快照已注入（含状态快照）、死链 0
bash tools/deploy.sh --dry-run            # 看变更文件数，不提交
```

线上验收（`deploy.sh` 会自动跑一遍）：

```bash
for u in / /about/ /shop/ /stats/ /robots.txt /sitemap.xml /data/services.json /api/services /api/health; do
  printf '%-22s %s\n' "$u" "$(curl -s -o /dev/null -m 25 -w '%{http_code}' "https://xcoco.cc$u")"
done
curl -s -o /dev/null -m 25 -w 'rich100x: %{http_code}（期望 302）\n' https://xcoco.cc/rich100x/
curl -s https://xcoco.cc/api/services | python3 -m json.tool | head -20
```

---

## 13. 凭据与权限

| 文件 | 用途 |
|---|---|
| `~/.secrets/github-token` | GitHub classic PAT（全 scope），仓 xcoco-hub |
| `~/.secrets/cloudflare-api-token` | CF API Token：RUM 读、Access 读写、D1、Cache Purge、KV |
| `~/.secrets/cloudflare-account-id` | `a7eb061ef9a92abd16c6f8d8097828bf` |
| `~/.secrets/cloudflare-site-tag` | RUM site_tag `76abb682a6f546deb1993375781dbd9e` |
| SSH | `~/.ssh/id_ed25519_github`；ARM 机器用 `ubuntu@170.9.27.60` + `~/.ssh/id_rsa` |

`~` = `/vol1/@appshare/Harness`

---

## 14. 工具清单（`tools/`）

| 文件 | 作用 |
|---|---|
| `build.sh` | 构建总入口：快照 → hexo generate → 版本串 → 死链 |
| `deploy.sh` | 构建 + 推产物仓 + 线上验收（`--dry-run` / `--no-build` / `--msg`） |
| `snapshot-services.py` | D1 → `source/data/services.json`（`--check` 只比对） |
| `inline.py` | 内联 nav.css 与数据快照（首屏零请求），在 generate 之后、stamp 之前跑 |
| `stamp-assets.py` | 给 HTML 里的静态资源引用打内容指纹 `?v=` |
| `deadlink.py` | 站内死链扫描（会先剥掉 `<script>/<style>`） |
| `d1-sql.py` | 把 `.sql` 逐条丢给 D1 HTTP API 执行（`--dry-run` 只看不跑） |
| `sql/*.sql` | 数据库变更留档，按日期命名，可重复执行（幂等） |
| `fetch-cf-analytics.py` | Actions 用：抓 CF RUM 写 `data/traffic.json` |
| `fetch-traffic.py` | 早期 GitHub Traffic 版本，已弃用，仅留档 |
| `theme-patch.py` / `fontsheet.py` / `gen-covers.py` / `render-svg.js` / `scrape-posts.py` / `set-cf-beacon.py` | 博客时期的一次性脚本，站点不再用（`themes/anzhiyu` 一起可清理） |
