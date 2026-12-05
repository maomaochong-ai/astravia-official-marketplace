/**
 * 把 manifest 的 payload 指针回滚到 1.7.3.7（或改成新构建的可用包）。
 *
 * 为什么要有这个脚本：CGO_ENABLED=0 编出来的后端带的是 go-sqlite3 的 stub，
 * 一启动就 `go-sqlite3 requires cgo to work. This is a stub`。manifest 一旦指向这种包，
 * 用户升级即坏。回滚必须是一条命令的事。
 *
 * 用法：
 *   node scripts/rollback-canvas-payload.mjs --to 1.7.3.7 [--platform win32-x64] [--dry]
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const TAG = "plugin-open-ai-canvas-payloads";
const REPO = "maomaochong-ai/astravia-official-marketplace";
const MANIFEST = "D:/open-source-projects/astravia-official-marketplace/.tmp/payload-manifest.json";

const option = (name) => {
	const index = process.argv.indexOf(name);
	return index === -1 ? undefined : process.argv[index + 1];
};
const only = option("--platform");
const dry = process.argv.includes("--dry");

// GitHub 的 asset `digest` 字段就是 sha256，省掉下载 800 MB 再算一遍。
function assetDigests() {
	const json = execFileSync(
		"gh",
		["api", `repos/${REPO}/releases/tags/${TAG}`, "--jq", ".assets[] | {name, size, digest}"],
		{ encoding: "utf8" },
	);
	const map = new Map();
	for (const line of json.split("\n")) {
		if (!line.trim()) continue;
		const asset = JSON.parse(line);
		if (!asset.digest?.startsWith("sha256:")) continue;
		map.set(asset.name, { bytes: asset.size, sha256: asset.digest.slice(7) });
	}
	return map;
}

execFileSync("gh", ["release", "download", TAG, "--repo", REPO, "--pattern", "payload-manifest.json", "--dir", "D:/open-source-projects/astravia-official-marketplace/.tmp", "--clobber"]);
const manifest = JSON.parse(readFileSync(MANIFEST, "utf8"));
const digests = assetDigests();

const target = option("--to");
if (!target) throw new Error("需要 --to <payloadVersion>");

let changed = 0;
for (const [platform, entry] of Object.entries(manifest.platforms)) {
	if (only && platform !== only) continue;
	const file = `payload-${target}-${platform}.zip`;
	const asset = digests.get(file);
	if (!asset) {
		console.log(`✘ ${platform}: Release 里没有 ${file}，跳过`);
		continue;
	}
	entry.payload = { file, ...asset };
	manifest.payloadVersion = target;
	changed += 1;
	console.log(`✔ ${platform.padEnd(13)} -> ${file}  ${asset.bytes} bytes  ${asset.sha256.slice(0, 12)}…`);
}

if (!changed) throw new Error("没有任何平台被改动");
console.log(`\npayloadVersion -> ${manifest.payloadVersion}`);
writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);

if (dry) {
	console.log("(--dry：未上传)");
} else {
	execFileSync("gh", ["release", "upload", TAG, MANIFEST, "--repo", REPO, "--clobber"], { stdio: "inherit" });
	console.log("已上传 manifest");
}
