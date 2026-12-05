#!/usr/bin/env node
/**
 * 把目录打包成 zip —— **只写文件条目，绝不写目录条目**。
 *
 * 为什么不能用 Compress-Archive / tar 的 zip：它们会把目录写成 `dir/` 这样的条目，
 * 而上游的 payload 解包器把「以 / 结尾的条目」当普通文件 writeFileSync，
 * 于是 `web-dist/canvas/` 变成一个 0 字节文件 `canvas`，随后
 * mkdir `web-dist/canvas/models` 直接
 *   ENOTDIR: not a directory, mkdir '...\web-dist\canvas\models'
 * 首次启动就卡死在 100%。
 *
 * 只写文件条目时，解包器会自己 mkdir -p 每个文件的父目录，冲突消失。
 *
 * 用法：node scripts/zip-files-only.mjs <源目录> <输出.zip>
 */
import { deflateRawSync } from "node:zlib";
import { createWriteStream, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const CRC_TABLE = (() => {
	const table = new Int32Array(256);
	for (let index = 0; index < 256; index += 1) {
		let value = index;
		for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
		table[index] = value;
	}
	return table;
})();

function crc32(buffer) {
	let crc = -1;
	for (let index = 0; index < buffer.length; index += 1) crc = CRC_TABLE[(crc ^ buffer[index]) & 0xff] ^ (crc >>> 8);
	return (crc ^ -1) >>> 0;
}

/** 收集所有文件的相对路径（Posix 分隔符），目录本身不入清单。 */
function collectFiles(root, current = root, out = []) {
	for (const name of readdirSync(current)) {
		const full = join(current, name);
		if (statSync(full).isDirectory()) collectFiles(root, full, out);
		else out.push(relative(root, full).split("\\").join("/"));
	}
	return out;
}

function dosDateTime(date) {
	const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
	const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
	return { time, day };
}

const [source, target] = process.argv.slice(2);
if (!source || !target) throw new Error("用法：node scripts/zip-files-only.mjs <源目录> <输出.zip>");

const files = collectFiles(source).sort();
const chunks = [];
const central = [];
let offset = 0;

for (const relativePath of files) {
	const raw = readFileSync(join(source, relativePath));
	const compressed = deflateRawSync(raw, { level: 6 });
	const name = Buffer.from(relativePath, "utf8");
	const crc = crc32(raw);
	const { time, day } = dosDateTime(statSync(join(source, relativePath)).mtime);

	const local = Buffer.alloc(30 + name.length);
	local.writeUInt32LE(0x04034b50, 0);
	local.writeUInt16LE(20, 4); // version needed
	local.writeUInt16LE(0x0800, 6); // flags: UTF-8 文件名
	local.writeUInt16LE(8, 8); // method: deflate
	local.writeUInt16LE(time, 10);
	local.writeUInt16LE(day, 12);
	local.writeUInt32LE(crc, 14);
	local.writeUInt32LE(compressed.length, 18);
	local.writeUInt32LE(raw.length, 22);
	local.writeUInt16LE(name.length, 26);
	local.writeUInt16LE(0, 28); // extra length
	name.copy(local, 30);

	chunks.push(local, compressed);

	const entry = Buffer.alloc(46 + name.length);
	entry.writeUInt32LE(0x02014b50, 0);
	entry.writeUInt16LE(20, 4); // version made by
	entry.writeUInt16LE(20, 6); // version needed
	entry.writeUInt16LE(0x0800, 8);
	entry.writeUInt16LE(8, 10);
	entry.writeUInt16LE(time, 12);
	entry.writeUInt16LE(day, 14);
	entry.writeUInt32LE(crc, 16);
	entry.writeUInt32LE(compressed.length, 20);
	entry.writeUInt32LE(raw.length, 24);
	entry.writeUInt16LE(name.length, 28);
	entry.writeUInt16LE(0, 30); // extra
	entry.writeUInt16LE(0, 32); // comment
	entry.writeUInt16LE(0, 34); // disk start
	entry.writeUInt16LE(0, 36); // internal attrs
	entry.writeUInt32LE(0, 38); // external attrs
	entry.writeUInt32LE(offset, 42);
	name.copy(entry, 46);
	central.push(entry);

	offset += local.length + compressed.length;
}

const centralBuffer = Buffer.concat(central);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(0, 4);
end.writeUInt16LE(0, 6);
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(centralBuffer.length, 12);
end.writeUInt32LE(offset, 16);
end.writeUInt16LE(0, 20);

writeFileSync(target, Buffer.concat([...chunks, centralBuffer, end]));

const bytes = statSync(target).size;
console.log(`zip（仅文件条目）${files.length} 个 → ${target}  ${(bytes / 1048576).toFixed(1)} MB`);
