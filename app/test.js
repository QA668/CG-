#!/usr/bin/env node
// 冒烟测试：验证 MCP 服务器可启动并完成 JSON-RPC 握手
import { spawn } from "child_process";
import assert from "node:assert";

const server = spawn(process.execPath, ["index.js"], {
  cwd: new URL(".", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"),
  stdio: ["pipe", "pipe", "pipe"],
});

let stdoutBuf = "";
let gotResponse = false;

const timeout = setTimeout(() => {
  server.kill();
  console.error("失败：10 秒内未收到 initialize 响应");
  process.exit(1);
}, 10000);

server.stdout.on("data", (chunk) => {
  stdoutBuf += chunk.toString();
  for (const line of stdoutBuf.split("\n")) {
    if (!line.trim()) continue;
    try {
      const msg = JSON.parse(line);
      if (msg.id === 1 && msg.result) {
        gotResponse = true;
        assert.ok(msg.result.serverInfo, "initialize 响应应包含 serverInfo");
        assert.ok(msg.result.capabilities, "initialize 响应应包含 capabilities");
        console.log("initialize 响应:", JSON.stringify(msg.result.serverInfo));
      }
    } catch {
      // 非 JSON 行（如日志）忽略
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
const initRequest = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "smoke-test", version: "0.0.0" },
  },
});
server.stdin.write(initRequest + "\n");

setTimeout(() => {
  server.kill();
  clearTimeout(timeout);
  assert.ok(gotResponse, "应收到 initialize 响应");
  console.log("冒烟测试通过：服务器完成 JSON-RPC 握手");
  process.exit(0);
}, 3000);
