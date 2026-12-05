#!/usr/bin/env node
/**
 * 画布服务到底起没起？一条命令分开两种「启动失败」。
 *
 * 这两种情况的处置完全不同，但界面上的文案一样（都是「服务未就绪」）：
 *   A. 进程真的没起来    → 端口无人应答，或 health 返回非 200
 *   B. 进程起来了，宿主不认 → 端口健康 200，但 provider 的就绪记录停在一次超时上
 *
 * 判定依据：boot 会把「浏览器 origin」绑到 47810–47813 里的一个稳定端口
 * （`STABLE_ORIGIN_PORTS`），后端健康检查是 `GET /api/health/ready`。
 *
 * 用法：node scripts/check-canvas-service.mjs
 */
const PORTS = [47810, 47811, 47812, 47813];
const TIMEOUT_MS = 3000;

async function probe(port) {
	const started = Date.now();
	try {
		const response = await fetch(`http://127.0.0.1:${port}/api/health/ready`, {
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		const body = await response.text();
		let payload;
		try {
			payload = JSON.parse(body);
		} catch {
			payload = null;
		}
		return {
			port,
			status: response.status,
			ms: Date.now() - started,
			version: payload?.data?.build?.version ?? "?",
			commit: payload?.data?.build?.commit?.slice(0, 8) ?? "?",
			ready: payload?.data?.ready === true,
			database: payload?.data?.checks?.database ?? null,
			body: payload ? null : body.slice(0, 120),
		};
	} catch (error) {
		return { port, status: null, ms: Date.now() - started, error: error.name === "TimeoutError" ? "timeout" : String(error.message ?? error) };
	}
}

const results = await Promise.all(PORTS.map(probe));
const live = results.filter((item) => item.status === 200 && item.ready === true);

for (const item of results) {
	const where = `127.0.0.1:${item.port}`;
	if (item.status === 200) {
		console.log(`✔ ${where}  ${item.ms}ms  版本 ${item.version} (${item.commit})  ready=${item.ready}  database=${item.database}`);
	} else if (item.status === null) {
		console.log(`· ${where}  无应答（${item.error}）`);
	} else {
		console.log(`✘ ${where}  HTTP ${item.status}  ${item.body ?? ""}`);
	}
}

console.log("");
if (live.length > 0) {
	console.log(`结论：服务在 ${live.map((item) => item.port).join(", ")} 上健康。`);
	console.log("如果界面仍显示「服务未就绪」，那是宿主 provider 的就绪记录停在了上一次超时——");
	console.log("在「能力 → 我的 → 影策」点一次重新加载（或重启 Astravia），provider 会重新拉起并识别。");
	console.log("插件里「重新加载」不会丢数据：后端用的是同一个数据目录。");
} else {
	console.log("结论：四个稳定端口都没有健康应答 —— 服务确实没起来。");
	console.log("下一步：看主进程日志里 open-ai-canvas 的第一条错误，以及");
	console.log("  ~/.astravia/plugin-services/open-ai-canvas/open-ai-canvas/data/runtime/<版本>/");
	console.log("是否已经解压出 yingce-backend.exe（缺它说明 payload 没下载完）。");
}
process.exit(live.length > 0 ? 0 : 1);
