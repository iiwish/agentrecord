# 新会话上下文

## 项目入口

- GitHub：[iiwish/agentrecord](https://github.com/iiwish/agentrecord)，许可证为 MIT。
- npm 包名为 `@iiwish/agentrecord`，命令为 `agentrecord`。
- `src/cli.mjs` 分发命令，`src/build/` 生成工作画像，`src/wrapped/` 汇总年度用量。
- `site/` 是 [AI Recap](https://recap.ouvo.ai/) 的静态站点源码，示例仅使用构建时生成的虚构数据。

在仓库根目录使用 Node.js 24、sqlite3 和 pnpm：

```bash
pnpm install --frozen-lockfile
pnpm run check
pnpm run test:wrapped
pnpm run build:site
```

本机配置由 `agentrecord init` 生成。个人配置、会话、用量账本、账单、生成的年报和部署凭据不入库。测试使用隔离的临时目录与虚构数据。

## 关键产品决策

### 1. 默认不是招聘产品

默认输出是用户自己的 AI 工作画像，招聘视图只能作为显式开启的可选 audience。

原因：

- 招聘评分需要跨用户、跨岗位、跨公司校准。
- 早期直接输出高分会损害可信度。
- 用户自己的 work identity 和 agent context 更容易先成立。

### 2. 不输出无校准的绝对分数

画像可以包含能力评分、角色信号、证据强度、置信度，但要避免市场排名和“录用建议”。

评分原则：

- 证据驱动。
- 显示 confidence。
- 显示 missing evidence。
- token usage 只能作为 activity density，不是能力证明。

### 3. 本地优先

默认所有原始 trace 留在本地。公共 artifact 不应包含：

- raw prompt
- raw conversation
- raw session ID
- terminal output
- source code
- secrets
- private absolute paths

### 4. CLI 是核心，skill 是调用层

业务逻辑应该在 npm CLI 中：

- adapter
- normalizer
- evidence engine
- scoring
- renderer
- validator

skill 只做：

- 识别用户意图。
- 推断 locale/audience。
- 调用 CLI。
- 检查结果。
- 汇报输出位置和风险。

## 判断标准

每次新会话完成任务前至少检查：

- `npm run check`
- 相关命令是否能跑。
- public artifact 是否没有明显隐私泄露。
- 是否偏离“个人 AI 工作画像”核心定位。
