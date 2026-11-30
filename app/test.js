#!/usr/bin/env node
// 冒烟测试：1) MCP 服务器 JSON-RPC 握手；2) 调用 ping 工具并严格断言返回；3) 调用 version 工具并断言版本号
import { spawn } from "child_process";
import assert from "node:assert";
import { readFileSync } from "node:fs";

const expectedVersion = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf-8")
).version;

const server = spawn(process.execPath, ["index.js"], {
  cwd: new URL(".", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"),
  stdio: ["pipe", "pipe", "pipe"],
});

let stdoutBuf = "";
let handshakeOk = false;
let pingResult = null;
let versionResult = null;

const timeout = setTimeout(() => {
  server.kill();
  if (!handshakeOk) console.error("失败：10 秒内未收到 initialize 响应");
  else if (!pingResult) console.error("失败：10 秒内未收到 ping 响应");
  else console.error("失败：10 秒内未收到 version 响应");
  process.exit(1);
}, 10000);

function send(msg) {
  server.stdin.write(JSON.stringify(msg) + "\n");
}

server.stdout.on("data", (chunk) => {
  stdoutBuf += chunk.toString();
  const lines = stdoutBuf.split("\n");
  stdoutBuf = lines.pop(); // 末行可能不完整，留待下个 chunk
  for (const line of lines) {
    if (!line.trim()) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue; // 非 JSON 行（如日志）忽略
    }
    if (msg.id === 1 && msg.result) {
      handshakeOk = true;
      assert.ok(msg.result.serverInfo, "initialize 响应应包含 serverInfo");
      assert.ok(msg.result.capabilities, "initialize 响应应包含 capabilities");
      console.log("initialize 响应:", JSON.stringify(msg.result.serverInfo));
      // 握手完成：发 initialized 通知，随后调用 ping 工具
      send({ jsonrpc: "2.0", method: "notifications/initialized" });
      send({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "ping", arguments: {} },
      });
    }
    if (msg.id === 2 && msg.result) {
      pingResult = msg.result;
      // ping 通过：随后调用 version 工具
      send({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "version", arguments: {} },
      });
    }
    if (msg.id === 3 && msg.result) {
      versionResult = msg.result;
    }
  }
});

server.stderr.on("data", (chunk) => process.stderr.write(chunk));
server.on("error", (err) => {
  clearTimeout(timeout);
  console.error("服务器进程启动失败:", err.message);
  process.exit(1);
});

// 发送 MCP initialize 请求
send({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "smoke-test", version: "0.0.0" },
  },
});

const poll = setInterval(() => {
  if (pingResult && versionResult) {
    clearInterval(poll);
    server.kill();
    clearTimeout(timeout);
    // ping 工具断言
    assert.ok(Array.isArray(pingResult.content), "ping 响应应包含 content 数组");
    const text = pingResult.content[0]?.text;
    assert.ok(typeof text === "string", "ping 响应 content[0].text 应为字符串");
    const parsed = JSON.parse(text);
    assert.strictEqual(parsed.status, "ok", "status 应严格等于 'ok'");
    assert.strictEqual(parsed.message, "pong", "message 应严格等于 'pong'");
    console.log("ping 响应:", text);
    // version 工具断言
    assert.ok(Array.isArray(versionResult.content), "version 响应应包含 content 数组");
    const vText = versionResult.content[0]?.text;
    assert.ok(typeof vText === "string", "version 响应 content[0].text 应为字符串");
    const vParsed = JSON.parse(vText);
    assert.strictEqual(vParsed.version, expectedVersion,
      `version 应严格等于 package.json 中的 ${expectedVersion}，实际 ${vParsed.version}`);
    console.log("version 响应:", vText);
    console.log("冒烟测试通过：握手 + ping + version 工具调用");
    process.exit(0);
  }
}, 100);
