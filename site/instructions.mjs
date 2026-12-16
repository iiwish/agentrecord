export const platforms = {windows:"Windows · PowerShell",macos:"macOS",linux:"Linux",wsl:"WSL"};

export function detectPlatform(navigator) {
  const platform = navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || "";
  if (/win(dows|32|64)/i.test(platform)) return "windows";
  if (/mac|iphone|ipad/i.test(platform)) return "macos";
  return "linux";
}

// Only build-time constants belong in executable clipboard content.
export function instructions(year, version, platform) {
  if (!Number.isInteger(year) || !/^\d+\.\d+\.\d+$/.test(version) || !Object.hasOwn(platforms, platform)) {
    throw Error("Invalid release or platform");
  }
  const runner = `${platform==="windows"?"npx.cmd":"npx"} -y @iiwish/agentrecord@${version}`;
  function variant(account) {
    const folder = `~/.agentrecord/recaps/${year}-${account ? "account" : "local"}`;
    const scope = account
      ? "只允许通过已登录的 Codex CLI 补充账户日用量，不可用时只统计本地记录，不发起登录。"
      : "只读本机用量，不查询账户、不登录。";
    // Quoted tilde is expanded by AgentRecord itself, including in PowerShell.
    const terminal = `${runner} wrapped --year ${year} --locale zh-CN${account ? "" : " --no-account-usage"} --output "${folder}" --open`;
    const agent = `请直接在本机生成并打开 ${year} 年中文 AI 年报。没有终端权限就只给我命令。
目标环境：${platforms[platform]}。请确认 AI 工具的记录在这个环境里，Windows 和 WSL 不混算。检查 Node.js 24+ 和 npx；允许 npx 下载工具及依赖，缺少运行环境先问我，无需另装 SQLite。

在用户主目录执行。Windows PowerShell 用 npx.cmd，其他环境用 npx。已有年报时改用新目录：
${terminal}

${scope}不打开厂商控制台，不读取密钥或导入账单，不上传数据，不修改项目。
完成后返回 wrapped.html 的本机链接、总 Token、活跃天数、截止日和已知缺口。打不开浏览器时给出文件路径，别重复生成。无数据时先检查环境与目录，不估算，不贴原始会话，不自动分享。`;
    return {agent, terminal};
  }
  return {local:variant(false), account:variant(true), sync:`${runner} sync --year ${year} --no-account-usage`};
}
