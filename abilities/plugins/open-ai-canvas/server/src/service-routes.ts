/**
 * 本机运维路由：状态快照、准备页、载荷残留清理、检查更新
 *
 * 由 server/src/boot.ts 按职责切出（ADR-0012）。
 */
import fs from "node:fs";
import path from "node:path";
import { MANIFEST, DATA_DIR } from "./service-config.ts";
import { STATE, clearFailure, note, progressSnapshot } from "./preparation-state.ts";
import { progressPage } from "./preparation-progress-page.ts";
import { statSize } from "./http-transport.ts";
import { prepareRuntime } from "./preparation-orchestrator.ts";
import { checkPayloadUpdate, upgradePayload } from "./payload-update.ts";
import { SESSION_KEY, SESSION_TOKEN } from "./canvas-session-store.ts";
import { goPort } from "./backend-process.ts";
import { seedLocalFeatureDefaults } from "./feature-defaults.ts";
import { applyLocalDefaults } from "./local-defaults.ts";
import { LAST_WORKFLOW } from "./workflow-compiler.ts";
import { MCP_WAIT_MS, handleMcpRequest, rawCanvasApi, waitForBackend } from "./mcp-protocol-server.ts";
import { MCP_TOOLS, MCP_TOOL_GROUPS } from "./mcp-tool-catalog.ts";
import { AGENT_DIR, PROVISION_DIR } from "./payload-source-resolution.ts";
import { BRIDGE, bridgeExecutorOnline } from "./host-model-bridge.ts";

export function sendJson(res, body, status = 200) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
  });
  res.end(JSON.stringify(body));
}

/** 目录占用（递归）；算不出来就返回 0，清理不该因为统计失败而中止。 */
function directorySize(dir) {
  let total = 0;
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const target = path.join(dir, entry.name);
      total += entry.isDirectory() ? directorySize(target) : statSize(target);
    }
  } catch {
    // 权限/占用：当作 0
  }
  return total;
}

/**
 * 清掉运行残留（ADR-0011）。
 *
 * 三类东西会越积越多，而且界面上完全看不出来：
 *   1. 下载中间产物（`.partial.zip` / `.partN`）——一次失败下载就是几十上百 MB；
 *   2. 旧版本的已解包运行时目录（`1.7.3.7`、`agent-1.7.3.7`）——升级后没人回扫；
 *   3. 已解包完成的源 zip——解包目录在，它就只剩占位作用。
 *
 * 一律不碰当前正在用的那个版本（`MANIFEST.payloadVersion`）与它的 agent 目录。
 */
export function handlePayloadReset(res) {
  const removed = [];
  let freedBytes = 0;
  const current = String(MANIFEST.payloadVersion || "");
  const versionOf = (name) => name.replace(/^agent-/, "");
  // 版本号可能是四段（上游载荷用过 1.7.3.7），所以不能只写 `\d+.\d+.\d+`：
  // 写死三段就会把真正占空间的旧版本目录当成「不是版本目录」跳过。
  const looksLikeVersionDir = (name) => /^agent-\d+(\.\d+)+$/.test(name) || /^\d+(\.\d+)+$/.test(name);

  const roots = [PROVISION_DIR, AGENT_DIR].filter((dir) => typeof dir === "string" && dir.length > 0);
  for (const dir of roots) {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const target = path.join(dir, entry.name);
      // 下载中间产物
      if (entry.isFile() && /\.(partial\.zip|zip\.tmp)(\.part\d+)?$/.test(entry.name)) {
        try {
          freedBytes += statSize(target);
          fs.rmSync(target, { force: true });
          removed.push(entry.name);
        } catch {
          // 删不掉的忽略：下一次下载仍会尝试覆盖
        }
        continue;
      }
      // 旧版本的已解包目录
      if (entry.isDirectory() && looksLikeVersionDir(entry.name) && versionOf(entry.name) !== current) {
        const before = directorySize(target);
        try {
          fs.rmSync(target, { recursive: true, force: true });
          freedBytes += before;
          removed.push(entry.name);
        } catch {
          // 占用中（正在跑）就跳过，下一次清理再试
        }
      }
    }
  }

  // 已解包完成的源 zip：对应目录存在就不再需要它。
  const payloadDir = path.join(DATA_DIR, "payload");
  try {
    for (const entry of fs.readdirSync(payloadDir, { withFileTypes: true })) {
      if (!entry.isFile() || !/\.zip$/.test(entry.name)) continue;
      const target = path.join(payloadDir, entry.name);
      const match = entry.name.match(/payload-(\d+(?:\.\d+)+)-/);
      const version = match ? match[1] : "";
      const unpacked = version && roots.some((dir) => {
        try {
          return fs.existsSync(path.join(dir, version));
        } catch {
          return false;
        }
      });
      if (!unpacked) continue;
      try {
        freedBytes += statSize(target);
        fs.rmSync(target, { force: true });
        removed.push(entry.name);
      } catch {
        // 同上
      }
    }
  } catch {
    // 没有 payload 目录就是没残留
  }

  if (removed.length > 0) {
    STATE.receivedBytes = 0;
    STATE.totalBytes = 0;
    STATE.chunks = [];
    note(`已清理运行残留 ${removed.length} 项（${(freedBytes / 1048576).toFixed(1)} MB）`);
  }
  sendJson(res, {
    ok: true,
    removed,
    freedBytes,
    message: removed.length > 0 ? `已清理 ${(freedBytes / 1048576).toFixed(1)} MB 下载残留` : "没有需要清理的分片",
  });
}

// /__canvas/state 是插件侧真正的就绪判据：ready 只在后端子进程已报告监听地址时为真。
// 宿主看到的 /api/health/ready 恒 200（ADR-0003 决策 5），不能用来判断画布能不能用。
// origin 由调用方传入：它属于 origin.ts 的绑定结果，routes 只负责展示，不引反向依赖。
export function stateSnapshot(runtime: { origin?: string | null; originPinned?: boolean } = {}) {
  // 首次拿到会话后补一次本机默认值（功能开关、注册可用性、渠道地址）。单次生效、失败不抛：
  // 状态快照是高频轮询路径，不能把写请求的成败变成状态本身的成败。
  void applyLocalDefaults(runtime.origin);
  return {
    ...progressSnapshot(),
    ready: Boolean(goPort) && STATE.phase === "ready",
    backend: Boolean(goPort),
    // 插件视图用它显示「桥在线 / 离线」，没这个字段就只能猜。
    bridge: { executorOnline: bridgeExecutorOnline(), models: BRIDGE.models.length },
    workflow: LAST_WORKFLOW,
    // 地址栏该用的 origin（ADR-0010）。插件据此打开画布，两个端口不一致时才不用依赖 302。
    origin: runtime.origin ?? null,
    originPinned: Boolean(runtime.originPinned),
    // ADR-0001 兼容节：画布上游版本。载荷里没有 VERSION 文件，发布清单里倒是一直带着
    // upstream.tag/commit，所以说真话的成本为零（MANIFEST 在 resolveRuntimeDir 里总会取一次）。
    canvasVersion: MANIFEST.upstream?.tag || null,
    canvasCommit: MANIFEST.upstream?.commit || null,
    payloadVersion: MANIFEST.payloadVersion || null,
    // ADR-0002 决策 4：登录态。required 给视图提示「要重新登录」，storage 让「是否真的加密」可验证。
    session: { present: Boolean(SESSION_TOKEN), storage: SESSION_KEY ? "aes-256-gcm" : "plaintext" },
  };
}

export function servePreparation(req, res) {
  if (req.method === "GET" && req.url === "/api/health/ready") {
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ status: STATE.phase === "failed" ? "error" : "preparing", ...progressSnapshot() }));
    return;
  }

  if (req.method === "GET" && req.url === "/__canvas/progress") {
    sendJson(res, progressSnapshot());
    return;
  }

  // 插件视图的工具目录：只给名称、说明和分组，不给 inputSchema。
  // 视图只需要回答「这画布能做什么」，协议声明是 /mcp 的事。
  if (req.method === "GET" && req.url === "/__canvas/tools") {
    sendJson(res, {
      tools: MCP_TOOLS.map((tool) => ({
        name: tool.name,
        description: tool.description,
        group: MCP_TOOL_GROUPS[tool.name] ?? "other",
      })),
    });
    return;
  }

  // 功能开放：只读透传后端 /api/features。侧边栏缺哪几项由这些开关决定，与版本无关，
  // 所以视图必须能读到它们——否则“画布看起来少功能”只会被误诊成“版本滞后”。
  // 不提供写入：开关只能由管理员在画布自己的管理页改，插件不替用户写库。
  if (req.method === "GET" && req.url === "/__canvas/features") {
    void readFeatureSwitches().then(
      (result) => sendJson(res, result),
      (error) => sendJson(res, { ok: false, code: error?.code ?? "features-unavailable" }),
    );
    return;
  }

  // 检查更新（ADR-0017）：只探测不安装，失败也回 200——「查不到」是常态，不是错误。
  if (req.method === "GET" && req.url === "/__canvas/update-check") {
    void checkPayloadUpdate()
      .then((result) => sendJson(res, { ok: true, ...result }))
      .catch((error) => {
        sendJson(res, { ok: false, code: error?.code ?? "update-check-failed", message: error?.message ?? String(error) });
      });
    return;
  }

  // 升级跑完才回响应：下载 + 校验 + 重启都是分钟级，前端据此把它当成一个长请求。
  if (req.method === "POST" && req.url === "/__canvas/upgrade") {
    void upgradePayload()
      .then((result) => sendJson(res, { ok: true, ...result }))
      .catch((error) => {
        sendJson(res, { ok: false, code: error?.code ?? "payload-upgrade-failed", message: error?.message ?? String(error) });
      });
    return;
  }

  if (req.method === "POST" && req.url === "/__canvas/retry") {
    STATE.phase = "starting";
    STATE.message = "正在重试";
    clearFailure();
    STATE.receivedBytes = 0;
    STATE.totalBytes = 0;
    res.writeHead(202, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    void prepareRuntime();
    return;
  }

  if (req.method === "POST" && req.url === "/mcp") {
    // 后端还没就绪时把 MCP 握手挂住，而不是立刻回 503。多数客户端愿意等，
    // 直接报错会被当成"该服务不支持 MCP"并缓存下来。
    void waitForBackend(MCP_WAIT_MS).then((ready) => {
      if (ready) {
        handleMcpRequest(req, res);
        return;
      }
      res.writeHead(503, { "Content-Type": "application/json", "Retry-After": "10" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32000, message: "Runtime is still preparing" },
        }),
      );
    });
    return;
  }

  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  res.end(progressPage());
}

/**
 * 读后端的「功能开放」开关，解成视图能直接用的一层。
 *
 * 两个坑：① 后端所有响应都包在 {code,data,msg} 信封里，开关本体在 data.features；
 * ② 这个端点需登录，未登录回 401——那是“还没登录”，不是“读不到”，界面要给不同的下一步。
 * 画布自己的管理页路径写在回执里，客户端就不必硬编码一个上游路由。
 */
async function readFeatureSwitches() {
  const { status, body } = await rawCanvasApi("GET", "/api/features");
  if (status === 401) return { ok: false, code: "canvas-login-required" };
  if (status !== 200) {
    return { ok: false, code: body?.code ?? "canvas-unreachable", message: body?.message ?? null };
  }
  const features = body?.data?.features;
  if (!features || typeof features !== "object") return { ok: false, code: "features-missing" };
  // 首次读到「从未配置」时补上本地默认值，再以补写结果回执。
  const seeded = await seedLocalFeatureDefaults(features).catch(() => undefined);
  return { ok: true, features: seeded ?? features, settingsPath: "/admin/settings/features" };
}

// --- 模型桥（ADR-0006）---
// 画布只看见一个 OpenAI 兼容端点；真正的推理在插件运行时里用 ctx.ai 执行。
// 为什么是接力而不是直连：这个 shim 能监听端口但没有 ctx，插件运行时反过来。
// 两端各缺一半，队列拼起来才成立。宿主密钥始终不进这个文件、也不进画布配置。
