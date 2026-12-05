// 一次性检查：构建出的 shim 是否真的带上了本轮修复。
// 跑法：node scripts/check-boot-markers.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const boot = fs.readFileSync(path.join(root, "server", "boot.mjs"), "utf8");

const markers = [
	["registration env", 'CANVAS_REGISTRATION_ENABLED: "true"'],
	["provider plugins env", "ENABLE_PROVIDER_PLUGINS"],
	["feature defaults", "imageWorkbenchEnabled"],
	["mcp notifications", "notifications/"],
	["mcp not-ready guard", "canvas backend is starting"],
	["iframe cookie rewrite", "SameSite=None"],
];

let missing = 0;
for (const [label, marker] of markers) {
	const ok = boot.includes(marker);
	if (!ok) missing += 1;
	console.log(`${ok ? "ok  " : "MISS"}  ${label}  (${marker})`);
}
process.exit(missing === 0 ? 0 : 1);
