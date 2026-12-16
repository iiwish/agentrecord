import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { detectPlatform, instructions, platforms } from "../site/instructions.mjs";

const {version} = JSON.parse(fs.readFileSync(new URL("../package.json",import.meta.url)));
test("Browser platform detection uses the host; WSL is an explicit choice",()=>{
  assert.equal(detectPlatform({userAgentData:{platform:"Windows"},platform:"Linux"}),"windows");
  assert.equal(detectPlatform({platform:"Win32"}),"windows");
  assert.equal(detectPlatform({platform:"MacIntel"}),"macos");
  assert.equal(detectPlatform({platform:"Linux x86_64"}),"linux");
  assert.equal(detectPlatform({}),"linux");
});
for (const platform of Object.keys(platforms)) {
  test(`Website: consistent, local-first instructions for ${platform}`, () => {
    const {local,account,sync} = instructions(2026,version,platform);
    const base = `${platform==="windows"?"npx.cmd":"npx"} -y @iiwish/agentrecord@${version}`;
    assert.equal(local.terminal, base+' wrapped --year 2026 --locale zh-CN --no-account-usage --output "~/.agentrecord/recaps/2026-local" --open');
    assert.equal(account.terminal, base+' wrapped --year 2026 --locale zh-CN --output "~/.agentrecord/recaps/2026-account" --open');
    assert.equal(sync, base+" sync --year 2026 --no-account-usage");
    for(const {agent,terminal} of [local,account]) {
      assert.deepEqual(agent.split("\n").filter(line=>line.startsWith("npx")), [terminal]);
      assert(agent.includes(platforms[platform]));
      assert.match(agent,/wrapped\.html/);
      assert.match(agent,/不自动分享/);
      assert.doesNotMatch(terminal,/--billing|@latest/);
    }
    assert.match(local.agent,/不查询账户、不登录/);
    assert.match(account.agent,/已登录的 Codex CLI/);
    assert.match(account.agent,/不可用时只统计本地记录/);
  });
}
test("Website: never interpolate shell syntax or a moving npm tag", () => {
  assert.throws(()=>instructions(2026,"latest","windows"));
  assert.throws(()=>instructions("2026; ls",version,"linux"));
  assert.throws(()=>instructions(2026,"0.1.0 --other","macos"));
  assert.throws(()=>instructions(2026,version,"__proto__"));
});
