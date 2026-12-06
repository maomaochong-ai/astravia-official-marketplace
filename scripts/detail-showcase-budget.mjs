#!/usr/bin/env node
/**
 * 详情页「消息气泡」字数预算检查。
 *
 * 宿主把 showcase 的气泡按 `line-clamp-2` 裁切（`showcase-templates.tsx`: chat-thread 的
 * compact 气泡是 `line-clamp-2 px-2.5 text-[11px]`，窗口 `max-w-[22rem]`）。文案超了不会换行
 * 变高，而是被圆角容器直接截断——读者看到的是一句没说完的话。
 *
 * 这里按真实排版算一次可用宽度，给出每条的估算行数与是否越界：
 *   - 气泡可用宽 ≈ 260px（22rem 窗口 − 内边距 − 头像 − 气泡内边距）
 *   - 两行预算 ≈ 520px
 *   - 拉丁字母 ≈ 5.9px/字，中日韩 ≈ 11px/字
 *
 * 用法：
 *   node scripts/detail-showcase-budget.mjs            # 列出越界项
 *   node scripts/detail-showcase-budget.mjs --all      # 列出全部
 *   node scripts/detail-showcase-budget.mjs --strict   # 越界即非零退出（可接进 CI）
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = process.cwd();
const TYPES = ["skills", "mcp", "plugins", "bundles"];
const BUBBLE_WIDTH_PX = 260;
const BUBBLE_LINES = 2;
const BUDGET_PX = BUBBLE_WIDTH_PX * BUBBLE_LINES;
const LATIN_PX = 5.9;
const CJK_PX = 11;

const args = new Set(process.argv.slice(2));
const showAll = args.has("--all");
const strict = args.has("--strict");

const isWide = (char) => /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/u.test(char);

/** 估算宽度（px）与折行数。 */
function measure(text) {
    let width = 0;
    for (const char of text) width += isWide(char) ? CJK_PX : LATIN_PX;
    return { width, lines: Math.max(1, Math.ceil(width / BUBBLE_WIDTH_PX)) };
}

const rows = [];
for (const type of TYPES) {
    const base = join(ROOT, "abilities", type);
    if (!existsSync(base)) continue;
    for (const slug of readdirSync(base)) {
        for (const file of ["detail.json", "detail.zh.json"]) {
            const path = join(base, slug, file);
            if (!existsSync(path)) continue;
            let doc;
            try {
                doc = JSON.parse(readFileSync(path, "utf8"));
            } catch {
                rows.push({ slug, file, error: "invalid JSON" });
                continue;
            }
            for (const block of doc.blocks ?? []) {
                if (block.type !== "showcase" || !block.showcase) continue;
                const reply = String(block.showcase.assistant_reply ?? "");
                const template = String(block.showcase.template ?? "");
                const { width, lines } = measure(reply);
                rows.push({
                    slug,
                    file,
                    template,
                    length: [...reply].length,
                    width: Math.round(width),
                    lines,
                    over: width > BUDGET_PX,
                    reply,
                });
            }
        }
    }
}

const offenders = rows.filter((row) => row.over || row.error);
const listed = showAll ? rows : offenders;
listed.sort((left, right) => (right.width ?? 0) - (left.width ?? 0));

if (!listed.length) {
    console.log(`OK: ${rows.length} showcase(s), every bubble fits ${BUBBLE_LINES} lines (~${BUDGET_PX}px).`);
} else {
    console.log(`${rows.length} showcase(s); ${offenders.length} over the ${BUBBLE_LINES}-line budget (~${BUDGET_PX}px):\n`);
    for (const row of listed) {
        const where = `${row.slug}/${row.file}`;
        if (row.error) {
            console.log(`  ! ${where}: ${row.error}`);
            continue;
        }
        const flag = row.over ? "×" : "·";
        console.log(`  ${flag} ${where.padEnd(46)} ${String(row.width).padStart(4)}px  ~${row.lines} lines  ${row.template}`);
        if (row.over) console.log(`      ${row.reply.slice(0, 96)}${row.reply.length > 96 ? "…" : ""}`);
    }
    console.log("\n修法：把文案压到两行以内（拉丁 ~88 字 / 中文 ~47 字），不要靠气泡变高——");
    console.log("宿主的 line-clamp-2 是硬裁切，超出的部分不会显示出来。");
}

if (strict && offenders.length) process.exitCode = 1;
