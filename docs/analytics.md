# AI Recap 官网统计

## 在哪里看

运营者在仓库根目录运行以下命令（Node.js 24、pnpm，首次使用先运行 `pnpm install --frozen-lockfile` 和 `pnpm exec wrangler login`）：

```sh
pnpm stats
pnpm stats 30
pnpm stats 30 --json
```

默认显示最近 7 天，接受 1 至 90 天。滚动窗口按 UTC 日期分组，首尾可能不满一天，无事件日期略去。数据来自 Cloudflare Workers Analytics Engine 的 `ouvo_recap_events`，按 `SUM(_sample_interval)` 加权，采样时是估计值。[原始事件保留三个月](https://developers.cloudflare.com/analytics/analytics-engine/limits/)，需要年度对比时可定期导出汇总，避免重复加总重叠时段。

多账户使用 `CLOUDFLARE_ACCOUNT_ID` 指定账户。自动化查询可用相同变量配合 `CF_ANALYTICS_TOKEN`（仅限对应账户的 [Account Analytics Read](https://developers.cloudflare.com/analytics/analytics-engine/sql-api/)）。凭据只用于运营者本机向官方接口查询，不放进站点、仓库、命令行参数或 npm 包。官网没有公开读取接口。

[Cloudflare 控制台](https://dash.cloudflare.com/) → Workers & Pages → `ouvo-ai-recap` → Metrics 查看请求和错误；[请求量](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/)不是首页浏览量。自定义事件不依赖 Web Analytics 脚本。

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

仅正式官网首页向同源 `POST /_events` 发送事件名、分类和外观三个枚举值。Worker 拒绝未知值、额外字段和跨站来源，不保存请求头、IP、完整链接、用户编号、品牌选择、指令内容或年报数据。网络请求仍由 Cloudflare 处理。所有二维码共享 `https://recap.ouvo.ai/?from=poster`，文案使用不带来源的链接。

[官网常见问题](https://recap.ouvo.ai/#statistics)可关闭后续统计；选择保存在该浏览器。DNT 或 GPC 开启时不发送。拦截器、离线和伪造请求均可能影响计数。示例年报、CLI、私人 HTML 和分享文件不发事件。

发布者运行 `pnpm run build:site` 后用 `pnpm exec wrangler deploy --config site/wrangler.jsonc` 发布官网静态文件与事件 Worker。只读查询工具不部署到网站。
