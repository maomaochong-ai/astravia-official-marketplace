#!/usr/bin/env node
/**
 * 重做 boot.mjs 内嵌的「运行时准备 / 失败」页面外观。
 *
 * 那个页面在浏览器里打开，由 boot.mjs 的 `progressPage()` 生成 HTML+CSS。
 * 原版排版偏工程调试页：错误信息占一大片红字、事实行挤成一行、没有品牌感。
 *
 * 这里只换 <style> 内容并在 .wrap 里插入一行品牌头 —— **不动任何 id**，
 * 页面里那段脚本靠 id 更新内容，DOM 结构保持不变。
 *
 * 幂等：已打过补丁的文件里带 `astravia-progress-page-v1` 标记，直接跳过。
 *
 * 用法：node scripts/patch-canvas-progress-page.mjs <boot.mjs>
 */
import { readFileSync, writeFileSync } from "node:fs";

const MARKER = "astravia-progress-page-v1";
const target = process.argv[2];
if (!target) throw new Error("用法：node scripts/patch-canvas-progress-page.mjs <boot.mjs>");

let source = readFileSync(target, "utf8");
if (source.includes(MARKER)) {
	console.log("progress page 已打过补丁，跳过");
	process.exit(0);
}

const STYLE_START = "<style>";
const STYLE_END = "</style>";
const styleStart = source.indexOf(STYLE_START);
const styleEnd = source.indexOf(STYLE_END, styleStart);
if (styleStart < 0 || styleEnd < 0) throw new Error("找不到 <style> 块，上游结构变了");

const css = `${STYLE_START}/* ${MARKER} */
:root{color-scheme:light dark;--bg:#f7f7f8;--card:#ffffff;--fg:#18181b;--muted:#71717a;--faint:#a1a1aa;
--line:#e6e6e9;--track:#eeeef1;--bar:#18181b;--danger:#b42318;--danger-bg:#fef3f2}
@media (prefers-color-scheme:dark){:root{--bg:#0b0b0d;--card:#141417;--fg:#fafafa;--muted:#a1a1aa;
--faint:#71717a;--line:#26262b;--track:#232327;--bar:#fafafa;--danger:#fda29b;--danger-bg:#2a1512}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
background:var(--bg);color:var(--fg);font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",
"PingFang SC","Microsoft YaHei",sans-serif;padding:32px 24px}
.wrap{width:min(520px,100%);background:var(--card);border:1px solid var(--line);border-radius:16px;
padding:26px 26px 22px;box-shadow:0 1px 2px rgba(0,0,0,.04),0 12px 32px -18px rgba(0,0,0,.28)}
.brand{display:flex;align-items:center;gap:8px;margin:0 0 16px;color:var(--faint);font-size:12px;
letter-spacing:.02em}
.brand i{width:8px;height:8px;border-radius:3px;background:#0007cd;display:inline-block}
.brand b{color:var(--muted);font-weight:600}
h1{margin:0;font-size:16px;font-weight:600;letter-spacing:-.01em}
.sub{margin:6px 0 0;color:var(--muted);font-size:12.5px;line-height:1.55}
.status{margin:22px 0 0;display:flex;align-items:baseline;justify-content:space-between;gap:16px;
font-size:12px;color:var(--muted)}
#stage{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#pct{font-variant-numeric:tabular-nums;color:var(--fg);font-weight:600}
.track{margin:10px 0 0;height:5px;border-radius:999px;background:var(--track);overflow:hidden}
.bar{height:100%;width:0;border-radius:999px;background:var(--bar);
transition:width .45s cubic-bezier(.4,0,.2,1)}
.bar.idle{animation:breathe 1.8s ease-in-out infinite}
@keyframes breathe{0%,100%{opacity:.18}50%{opacity:.6}}
.facts{margin:14px 0 0;display:flex;flex-wrap:wrap;gap:8px;color:var(--muted);font-size:11.5px;
font-variant-numeric:tabular-nums}
.facts span{background:var(--bg);border:1px solid var(--line);border-radius:999px;padding:2px 9px}
.facts span:empty{display:none}
.msg{margin:12px 0 0;color:var(--muted);font-size:12px;line-height:1.6;word-break:break-word}
.actions{margin:20px 0 0;display:flex;gap:8px}
.log{margin:18px 0 0;padding:10px 12px;border-radius:10px;background:var(--bg);border:1px solid var(--line);
color:var(--faint);font:11.5px/1.75 ui-monospace,SFMono-Regular,Menlo,monospace;max-height:120px;
overflow:auto}
.log div{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.err{margin:16px 0 0;padding:12px 14px;border-radius:10px;background:var(--danger-bg);
color:var(--danger);font:11.5px/1.7 ui-monospace,SFMono-Regular,Menlo,monospace;
white-space:pre-wrap;word-break:break-word;max-height:180px;overflow:auto}
button{margin:0;padding:8px 16px;border:0;border-radius:9px;background:var(--bar);color:var(--card);
font:inherit;font-size:13px;font-weight:500;cursor:pointer;transition:opacity .15s}
button:hover{opacity:.88}
button.ghost{background:transparent;color:var(--muted);box-shadow:inset 0 0 0 1px var(--line)}
button[disabled]{opacity:.45;cursor:default}
${STYLE_END}`;

source = source.slice(0, styleStart) + css + source.slice(styleEnd + STYLE_END.length);

// 品牌行：插在 .wrap 之后。JS 不碰 .brand，安全。
const wrapAnchor = '<div class="wrap">';
const wrapIndex = source.indexOf(wrapAnchor);
if (wrapIndex < 0) throw new Error("找不到 .wrap，上游结构变了");
const brand = `${wrapAnchor}\n  <div class="brand"><i></i><b>影策</b><span>Yingce Canvas</span></div>`;
source = source.slice(0, wrapIndex) + brand + source.slice(wrapIndex + wrapAnchor.length);

writeFileSync(target, source);
console.log(`progress page 已更新：${target}`);
