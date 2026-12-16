// Only build-time constants belong in executable clipboard content.
export function instructions(year, version) {
  if (!Number.isInteger(year) || !/^\d+\.\d+\.\d+$/.test(version)) throw Error("Invalid release");
  const runner = `npx -y @iiwish/agentrecord@${version}`;
  function variant(account) {
    const folder = `~/.agentrecord/recaps/${year}-${account ? "account" : "local"}`;
    const scope = account
      ? "除下载工具外，只允许通过已登录的 Codex CLI 补充账户日用量。不可用时只统计本地记录，不要发起登录。"
      : "除 npx 下载工具和依赖外，只统计本机用量，不查询账户、不登录。";
    const terminal = `${runner} wrapped --year ${year} --locale zh-CN${account ? "" : " --no-account-usage"} --output ${folder} --open`;
    const agent = `请在我的电脑上生成并打开 ${year} 年 AI 年报（中文）。先检查 Node.js 24+、npx 和 sqlite3，安装系统依赖前先问我。若无法运行本机命令，请直接给我下面的命令。

在用户主目录执行，若输出目录已有报告，请把 --output 改为新的同级目录：
${terminal}

${scope}不要打开厂商控制台、读取密钥、导入账单、上传数据或修改项目。
完成后给我 wrapped.html 的本机链接，用一句话概括总 Token 和活跃天数，注明统计截止日和已知缺口。没有记录就如实说明，不估算，不贴原始会话，不自动分享。`;
    return {agent, terminal};
  }
  return {local:variant(false), account:variant(true), sync:`${runner} sync --year ${year} --no-account-usage`};
}
