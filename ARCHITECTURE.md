# xcoco 站点架构

> 最后更新：2026-12-04（CF Pages 已重新连接新仓库名） · 面向「下次接手的 AI / 人」：读完这一篇就能直接动手，不需要翻聊天记录。

---

## 0. 三十秒速览

| 是什么 | 在哪 |
|---|---|
| 站点 | `https://xcoco.cc`（Cloudflare Pages 项目 `xcoco-blog`） |
| 源码工程 | `/vol1/1000/Harness/blog-src` |
| 产物仓 | `xcoco-hub/xcoco-hub.github.io`（main） |
| 预览域 | `https://breeze88-blog.pages.dev`（subdomain 由创建时固定，改名/重连都不会变） |
| 数据 | Cloudflare **D1** 库 `xcoco-services`（services 16 条 / groups 5 条） |
| 页面 | 6 个纯静态 HTML，Hexo 只当构建器（空主题 `themes/none`） |
| 后台 | `/rich100x/`，Cloudflare Access 保护（GitHub 登录） |
| 部署 | `npx hexo generate && bash tools/deploy.sh --msg "说明"` |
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
                    │  ├ 6 个静态页       │  │  km  独角数卡（卡密商城） │
                    │  ├ 4 个 Functions  │  │  zf  彩虹易支付          │
                    │  └ 绑定 D1         │  │  1p  1Panel 面板         │
                    └─────────┬─────────┘  │  aut autMan 机器人       │
                              │            │  ai / a2a / pm / api     │
                              ▼            └─────────────────────────┘
                    ┌───────────────────┐
                    │ D1 xcoco-services │
                    └─────────▲─────────┘
                              │
                    GitHub Actions（每日 01:17 UTC 抓 CF RUM → data/traffic.json）
```

---

## 2. 页面（全部 `skip_render`，不套主题）

| 路径 | 源文件 | 说明 |
|---|---|---|
| `/` | `source/index.html` | 服务台，卡片由 `/api/services` 动态渲染 |
| `/about/` | `source/about/index.html` | 关于 |
| `/shop/` | `source/shop/index.html` | 商城说明 |
| `/stats/` | `source/stats/index.html` | 流量看板（`noindex`，读 `data/traffic.json`） |
| `/rich100x/` | `source/rich100x/index.html` | 管理台（Access 保护） |
| `/404.html` | `source/404.html` | 自定义 404 |

- 共用样式：`source/css/nav.css`（约 6.6 KB，亮/暗色自适应）
- `_config.yml` 的 `skip_render` 必须包含：`index.html`、`404.html`、`rich100x/**`、`stats/**`、`about/**`、`shop/**`
- `theme: none`（`themes/none` 是空主题，只为满足 Hexo 的结构要求）
- 构建产物：**约 164 KB / 16 个文件 / 6 ms**。任何体积暴涨都说明有主题资源被误复制进来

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

**为什么是 D1 不是 KV**：KV 写入→全球生效实测要 **近 4 分钟**；D1 读主库强一致，**实测 3 秒**。KV 绑定（`SERVICES`）还留着当回退，代码已不用。

---

## 4. API 层（Pages Functions）

| 路由 | 文件 | 保护 | 作用 |
|---|---|---|---|
| `GET /api/services` | `functions/api/services.js` | 公开 | 返回 `is_public=1` 的服务 + 有服务的分组 |
| `GET /api/health` | `functions/api/health.js` | 公开 | 探测 `probe` 非空的地址，返回 `{id:{code,ms}}` |
| `GET/POST/PUT/DELETE /rich100x/api/services` | `functions/rich100x/api/services.js` | Access | 服务 CRUD |
| `GET/POST/PUT/DELETE /rich100x/api/groups` | `functions/rich100x/api/groups.js` | Access | 分组 CRUD |

**接口必须放在 `/rich100x/api/*` 下**：Cloudflare Access 的会话按 application 隔离，若单独保护 `/admin-api`，用户登录管理台后还会被要求二次授权，浏览器跟随跨域重定向会被 CORS 拦，页面表现为「一直读取中」。

前端请求全部带 `?t=Date.now()` 且 `cache: no-store`。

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
   │ npx hexo generate（产出 public/，164KB）
   ▼
bash tools/deploy.sh [--dry-run] [--msg "..."]
   │ clone 产物仓 → rsync public/ → 同步 functions/ .github/ tools/ → commit → push（ssh）
   ▼
GitHub  xcoco-hub/xcoco-hub.github.io  (main)
   │ webhook
   ▼
Cloudflare Pages 项目 xcoco-blog  → 自动构建 → xcoco.cc
```

`deploy.sh` 的关键行为：

- `rsync --delete` 会把产物仓里多余的文件删掉，所以 **`public/` 是唯一事实来源**
- 排除项：`data/traffic.json`（由 Actions 独占）、`.github/`（workflow 本体）
- 用 `--chmod=D755,F755` 对齐产物仓历史权限（NAS 新建文件默认 700）
- 额外同步：`functions/`（必须在仓库根才生效）、`.github/`、`tools/fetch-cf-analytics.py`、`ARCHITECTURE.md`

另一条独立链路：**流量数据**由 GitHub Actions `traffic-snapshot` 每日 UTC 01:17 抓 Cloudflare RUM（`rumPageloadEventsAdaptiveGroups`），用 GitHub Contents API 提交 `data/traffic.json`。

---

## 7. 缓存策略（三轮踩坑后的最终版）

| 对象 | 策略 | 原因 |
|---|---|---|
| HTML | **不缓存**（`cf-cache-status: DYNAMIC`） | 站小，缓存省不下多少，且制造「改了不生效」 |
| 静态资源 `.css/.js/字体/图片` | 边缘 **30 天** | 省带宽；**改文件必须升 `?v=日期` 版本串** |
| `/api/*` `/rich100x/api/*` | `no-store` | 数据要实时 |
| `aut.xcoco.cc` | 例外不缓存 | autMan 会话接口不能用 CDN 缓存 |

当前 zone 上只剩 3 条 Cache Rules：`aut bypass`、`api-bypass`、`static-assets`。
ruleset id `8a5ae4cdc57a4fc29ce7ca7777d3f7cb`，zone `160afaa06c58cdc9bffc7904e270906b`。

---

## 8. 流量看板

- 数据源：Cloudflare Web Analytics (RUM)，site_tag `76abb682a6f546deb1993375781dbd9e`（zone 级，含所有子域）
- 采集：`tools/fetch-cf-analytics.py`，workflow 命令 `--days 30 --out data/traffic.json`
- 展示：`/stats/` 只显示**流量总量**；来源按类别汇总（直接访问 / 站内跳转 / 外部站点），**不显示具体域名**；热门页面用白名单只留本站公开路径
- 状态探测：`/api/health` 从 D1 读 `probe`，5 秒超时，`redirect: manual`（302 也算活着）

---

## 9. 坑（每个都踩过，别再踩）

| # | 现象 | 根因 | 解法 |
|---|---|---|---|
| 1 | 改完页面/数据看不到效果 | Cache Rule 把无扩展名路径当 HTML 缓存 1 小时 | 已删除该规则；静态资源仍缓存 |
| 2 | 后台「一直读取中」 | 接口与页面分属两个 Access 应用，会话不通用 | 接口放到 `/rich100x/api/` 同前缀 |
| 3 | Worker 返回 500 `error 1101` | `kv.get(key, {cacheTtl: 0})` 非法（最小 60 秒） | 用 D1，或 cacheTtl ≥60 |
| 4 | 外链按钮变成一行蓝字 | 主题/Hexo 过滤给外链 `<a>` 注入 `class="link"`，与手写 class 冲突（重复 class 属性，浏览器只认第一个） | 样式挂在包裹层上 |
| 5 | 主题脚本改了 `.bak` 仍生效 | Hexo 加载 `themes/*/scripts/**` 下**所有文件**，不看扩展名 | 必须移出目录 |
| 6 | 构建产物突然 31MB | 主题的 `source/`（js/webfonts）被复制进 `public/` | 用空主题 `themes/none` |
| 7 | 部署后 chmod 噪音上百个 mode 变更 | NAS 新建文件默认 700 | `deploy.sh` 已加 `--chmod=D755,F755` |
| 8 | `git clone` 偶发 `HTTP2 framing` 失败 | 网络层 | 改用 GitHub Contents API，或走 `deploy.sh` 的 ssh 通道 |
| 9 | `1p.xcoco.cc` 曾 000 连不上 | 服务/证书状态变化，非配置问题 | `/api/health` 会显示，按需排查源站 |

---

## 10. 已知欠债

| # | 问题 | 建议 |
|---|---|---|
| 1 | `zf.xcoco.cc` 返回 404（聚合支付），卡片已设自用 | 上 ARM 查容器/vhost |
| 2 | `ai.xcoco.cc`、`api.xcoco.cc` 返回 526（源站证书） | 查证书链 |
| 3 | 客服QQ 卡片 `mqqwpa://...uin=2531166077` 暴露在 HTML，桌面点不动 | 方案：`/go/:slug` 中转 + `type: copy`（复制号码） |
| 4 | ~~CF Pages 面板里仓库显示旧名~~ **已修（2026-12-04）**：在面板断开 Git 连接后重连 `xcoco-hub/xcoco-hub.github.io`，`source.config` 已更新，repo_id 不变、绑定与域名全部保留 |
| 5 | KV namespace `xcoco-services` 仍绑定但代码不用 | 可删，留着当回退 |
| 6 | `themes/anzhiyu`（3.4MB）留在仓库作备份 | 可删 |

---

## 11. 常见改动怎么下手

| 想改什么 | 怎么做 |
|---|---|
| 改页面文案/样式 | 编辑 `source/**` 或 `source/css/nav.css` → `hexo generate` → `deploy.sh`（CSS 记得升 `?v=`） |
| 加/改服务卡片 | 打开 `/rich100x/`，用「+ 添加服务」；或直接改 D1 `services` 表 |
| 加/改分组 | `/rich100x/` 顶部「分组」区块（↑↓ 调序 / 改名 / 删除 / 新建） |
| 改状态探测目标 | 编辑卡片里的「状态探测地址」（`probe`） |
| 改缓存行为 | Zone → Rules → Cache Rules（ruleset 见 §7） |
| 改流量采集 | `.github/workflows/traffic.yml` + `tools/fetch-cf-analytics.py` |
| 换主题/加渲染页面 | 需要给 `themes/none` 补 layout，或换回真主题（注意产物会暴涨） |

---

## 12. 验收清单（改完必跑）

```bash
cd /vol1/1000/Harness/blog-src
npx hexo generate                         # 看输出体积，164KB 左右才正常
python3 tools/deadlink.py                 # 应输出「死链条数: 0」
bash tools/deploy.sh --dry-run            # 看变更文件数

# 线上
curl -o /dev/null -w '%{http_code}\n' https://xcoco.cc/
curl -s https://xcoco.cc/api/services | python3 -m json.tool | head -20
curl -s https://xcoco.cc/api/health   | python3 -m json.tool | head -20
curl -o /dev/null -w '%{http_code}\n' https://xcoco.cc/rich100x/    # 期望 302（Access）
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
