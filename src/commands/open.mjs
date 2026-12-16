import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

import { loadConfig, runtimePlatform } from "../core/config.mjs";

export async function runOpen({ options }) {
  const config = loadConfig(options);
  const htmlFile = path.join(config.resolved.profileDir, "index.html");

  if (!fs.existsSync(htmlFile)) {
    console.error(JSON.stringify({
      ok: false,
      file: htmlFile,
      message: "index.html was not found. Run `agentrecord build` first, then retry `agentrecord open`."
    }, null, 2));
    process.exitCode = 1;
    return;
  }

  const result = await openFile(htmlFile);
  if (!result.ok) {
    console.error(JSON.stringify({
      ok: false,
      file: htmlFile,
      message: result.message,
      fallback: "Open the file manually in a browser."
    }, null, 2));
    process.exitCode = 1;
    return;
  }

  console.log(JSON.stringify({
    ok: true,
    file: htmlFile,
    opener: result.opener
  }, null, 2));
}

export async function openFile(file) {
  const candidates = openerCandidates(file);
  const failures = [];

  for (const candidate of candidates) {
    const result = await spawnAndWait(candidate.command, candidate.args, candidate.env);
    if (result.ok) return { ok: true, opener: candidate.command };
    failures.push(`${candidate.command}: ${result.message}`);
  }

  return {
    ok: false,
    message: `No supported opener succeeded. ${failures.join(" | ")}`
  };
}

export function browserCandidates(platform = runtimePlatform(), env = process.env) {
  if (env.CHROME_PATH) return [env.CHROME_PATH];
  if (platform === "win32") {
    const roots = [...new Set([env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA].filter(Boolean))];
    return ["Google\\Chrome", "Microsoft\\Edge", "Chromium"].flatMap(folder =>
      roots.map(root => path.win32.join(root, folder, "Application", folder === "Microsoft\\Edge" ? "msedge.exe" : "chrome.exe")));
  }
  return [
    ...(platform === "darwin" ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Chromium.app/Contents/MacOS/Chromium"] : []),
    "google-chrome", "chromium", "chromium-browser", "microsoft-edge"
  ];
}

export function openerCandidates(file, platform = runtimePlatform()) {
  if (platform === "darwin") return [{ command: "open", args: [file] }];
  // Pass the filename as data, not as part of a cmd.exe or PowerShell expression.
  if (platform === "win32") return [{
    command: "powershell.exe",
    args: ["-NoProfile", "-NonInteractive", "-Command", "Invoke-Item -LiteralPath $env:AGENTRECORD_OPEN_FILE -ErrorAction Stop"],
    env: { ...process.env, AGENTRECORD_OPEN_FILE: file }
  }];
  return [
    ...(platform === "wsl" ? [{ command: "wslview", args: [file] }] : []),
    { command: "xdg-open", args: [file] },
    { command: "gio", args: ["open", file] }
  ];
}

function spawnAndWait(command, args, env) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      detached: false,
      env,
      windowsHide: true,
      stdio: "ignore"
    });

    child.on("error", (error) => {
      resolve({ ok: false, message: error.message });
    });

    child.on("close", (code) => {
      if (code === 0) resolve({ ok: true });
      else resolve({ ok: false, message: `exited with code ${code}` });
    });
  });
}
