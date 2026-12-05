#!/usr/bin/env node
/**
 * 让 payload 下载优先走 GitHub 直连，镜像只作后备。
 *
 * 实测（本机，中国网络）：`ghfast.top` 对分片请求返回 429，`gh-proxy.com` 在 TLS 握手上
 * 超时，250 MB 走了 19 分钟只收到 23 MB；而直连 github.com 单连接能跑到 2.4 MB/s。
 * 上游 `payloadBases()` 把「探测延迟最低的镜像」放在最前——但延迟低不等于吞吐高，
 * 分片一多就限流。
 *
 * 幂等：带 `astravia-payload-direct-first` 标记。
 *
 * 用法：node scripts/patch-canvas-payload-sources.mjs <boot.mjs>
 */
import { readFileSync, writeFileSync } from "node:fs";

const MARKER = "astravia-payload-direct-first";
const target = process.argv[2];
if (!target) throw new Error("用法：node scripts/patch-canvas-payload-sources.mjs <boot.mjs>");

let source = readFileSync(target, "utf8");
if (source.includes(MARKER)) {
	console.log("下载来源顺序已打过补丁，跳过");
	process.exit(0);
}

// 原实现：push(preferred) → 镜像 → 直连
const original = `function payloadBases(preferred) {
  const bases = [];
  const push = (base) => {
    const clean = String(base || "").replace(/\\/+$/, "");
    if (clean && !bases.includes(clean)) bases.push(clean);
  };
  push(preferred);
  for (const prefix of mirrorPrefixes()) push(\`\${prefix}\${PAYLOAD_BASE_URL}\`);
  push(PAYLOAD_BASE_URL);
  return bases;
}`;

const patched = `function payloadBases(preferred) {
  // ${MARKER}
  // 直连优先。镜像的延迟低但吞吐不稳：分片请求会被 429 限流或在 TLS 握手上超时，
  // 250 MB 能拖成二十分钟；直连单连接实测 2 MB/s 以上。镜像退到最后，只作兜底。
  const bases = [];
  const push = (base) => {
    const clean = String(base || "").replace(/\\/+$/, "");
    if (clean && !bases.includes(clean)) bases.push(clean);
  };
  push(PAYLOAD_BASE_URL);
  if (preferred && !mirrorPrefixes().some((prefix) => String(preferred).startsWith(prefix))) {
    push(preferred);
  }
  for (const prefix of mirrorPrefixes()) push(\`\${prefix}\${PAYLOAD_BASE_URL}\`);
  return bases;
}`;

if (!source.includes(original)) throw new Error("找不到 payloadBases 原实现，上游结构变了");
source = source.replace(original, patched);
writeFileSync(target, source);
console.log("下载来源顺序已改为直连优先");
