# AI Recap 官网统计

## 在哪里看

运营者在仓库根目录运行以下命令（Node.js 24、pnpm，首次使用先运行 `pnpm install --frozen-lockfile` 和 `pnpm exec wrangler login`）：

```sh
pnpm stats
pnpm stats 30
pnpm stats 30 --json
```

默认显示最近 7 天，接受 1 至 90 天。滚动窗口按 UTC 日期分组，首尾可能不满一天，无事件日期略去。数据来自 Cloudflare Workers Analytics Engine 的 `ouvo_recap_events`，按 `SUM(_sample_interval)` 加权，采样时是估计值。[原始事件保留三个月](https://developers.cloudflare.com/analytics/analytics-engine/limits/)。跨月、季度和年度对比使用 D1 日归档。

多账户使用 `CLOUDFLARE_ACCOUNT_ID` 指定账户。自动化查询可用相同变量配合 `CF_ANALYTICS_TOKEN`（仅限对应账户的 [Account Analytics Read](https://developers.cloudflare.com/analytics/analytics-engine/sql-api/)）。凭据只用于运营者本机向官方接口查询，不放进站点、仓库、命令行参数或 npm 包。官网没有公开读取接口。

[Web Analytics](https://dash.cloudflare.com/?to=/:account/web-analytics) → `ouvo.ai` → 添加筛选器，按主机名 `recap.ouvo.ai` 查看访问量、页面浏览量、访问来源和 Web Vitals。首页使用根域现有的自动设置，不手动加载第二份脚本。地区排除、自动程序过滤和拦截器都会使数据与自定义事件不同。含额外参数、未知锚点或详细来源路径的访问不启动 Web Analytics。

[Cloudflare 控制台](https://dash.cloudflare.com/) → Workers & Pages → `ouvo-ai-recap` → Metrics 查看请求和错误；[请求量](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/)不是首页浏览量。自定义事件不依赖 Web Analytics 脚本。

## 长期日归档

```sh
pnpm stats:archive 2026
pnpm stats:archive 2026-Q4
pnpm stats:archive 2026-12 --json
```

默认查询当前 UTC 年份。Cloudflare 控制台 → D1 → `ouvo-recap-archive` → `recap_daily` 可查看同一份数据。`--json` 包含分项与每日性能 P75；没有有效样本的性能指标留空，不能把多天的 P75 直接平均当作整月 P75。

独立 Worker `ouvo-recap-archive` 每天 03:17 UTC 执行，无公网路由，使用 [Analytics SQL 绑定](https://developers.cloudflare.com/analytics/sql-api/workers-binding/)和 D1 绑定，不需要个人令牌或本机在线。运营者在 Workers & Pages → `ouvo-recap-archive` → Cron 事件中核对运行状态。日表按 UTC 日期唯一，统计从 2026-12-16 开始。当天为暂存快照（`is_final=0`），次日按完整自然日替换，最近 7 个完整日自动复算以覆盖迟到数据。任务中断时自动向前补齐，最多回查 84 个完整日及当天。更早的归档不会被删除。

仅保存计数、枚举分布、性能样本量与分位数，不保留原始事件、请求头、来源网址或具体用户。Web 浏览与自定义首页事件是两种口径，不能相加；`web_visits` 按直接访问或来源主机与当前主机不同统计，`web_nonbot_*` 排除自动程序。Analytics SQL 对 `COUNT` 和 `countIf` 自动加权，性能分位数使用 `sampleInterval`。读取失败或结果不完整时不写入。重跑使用按日覆盖，不累计重复值。

维护命令（使用 Wrangler 登录，需对应的统计和 D1 权限）：

```sh
pnpm stats:backfill --dry-run
pnpm stats:backfill
```

新环境先创建同名独立 D1，运行 `pnpm stats:backfill --init` 建表和补录，再执行 `pnpm exec wrangler deploy --config archive/wrangler.jsonc`。只读预览不建表。归档库不绑定到公开官网，归档查询不进入 CLI 包。

## 指标口径

| 指标 | 口径 |
| --- | --- |
| 首页 `page_view` | 官网首页首次可见，每次加载最多一次，按亮暗外观汇总 |
| 其中海报 `qr_visit` | 带 `?from=poster` 的首页直接导航，排除可识别的刷新和历史回退。属于首页子集，不重复计数。转发标记链接也计入，不等同于实际扫码人数 |
| 示例 / GitHub | 首页对应链接点击，不代表目标页加载成功 |
| 复制给 AI / 复制命令 | 剪贴板写入成功，按目标运行环境汇总。复制成功率分母为两类成功加失败，不代表实际执行或生成报告 |
| 复制失败 | 自动写入失败，按 AI / 终端入口汇总，手动复制不计入 |
| 官网海报下载 | 官网工坊发起 PNG 下载，包括示例，按年度、工具排行、平台用量分类，不代表保存完成或分享 |

## 隐私和部署

仅正式官网首页向同源 `POST /_events` 发送事件名、分类和外观三个枚举值。Worker 拒绝未知值、额外字段和跨站来源，不保存请求头、IP、完整链接、用户编号、品牌选择、指令内容或年报数据。Cloudflare 另通过[真实用户度量](https://developers.cloudflare.com/web-analytics/get-started/rum-beacon/)处理首页访问和性能指标，使用同源 `/cdn-cgi/rum` 上报。所有二维码共享 `https://recap.ouvo.ai/?from=poster`，文案使用不带来源的链接。

[官网常见问题](https://recap.ouvo.ai/#statistics)可关闭后续统计；选择保存在该浏览器。DNT 或 GPC 开启时不发送。拦截器、离线和伪造请求均可能影响计数。示例年报、CLI、私人 HTML 和分享文件不发事件。

发布者运行 `pnpm run build:site` 后用 `pnpm exec wrangler deploy --config site/wrangler.jsonc` 发布官网静态文件与事件 Worker。只读查询工具不部署到网站。
